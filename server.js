require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const express = require('express');
const iconv = require('iconv-lite');
const OSS = require('ali-oss');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = 3000;

// JWT密钥
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// ==================== 阿里云OSS配置 ====================
const OSS_CONFIG = {
    region: process.env.OSS_REGION || 'oss-cn-hangzhou',
    bucket: process.env.OSS_BUCKET || 'your-bucket-name',
    accessKeyId: process.env.OSS_ACCESS_KEY_ID || 'your-access-key-id',
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET || 'your-access-key-secret',
    customDomain: process.env.OSS_CUSTOM_DOMAIN || null,
};

const USE_OSS = process.env.USE_OSS === 'true' || false;

let ossClient = null;
if (USE_OSS && OSS_CONFIG.accessKeyId !== 'your-access-key-id') {
    ossClient = new OSS({
        region: OSS_CONFIG.region,
        bucket: OSS_CONFIG.bucket,
        accessKeyId: OSS_CONFIG.accessKeyId,
        accessKeySecret: OSS_CONFIG.accessKeySecret,
    });
    console.log('✅ 阿里云OSS已启用');
} else {
    console.log('ℹ️ 使用本地存储（如需OSS请配置环境变量）');
}

function getFileUrl(filename, folder = '') {
    const fullPath = folder && folder !== '根目录' ? `${folder}/${filename}` : filename;
    const encodedPath = encodeURIComponent(fullPath).replace(/%2F/g, '/');
    
    if (USE_OSS && ossClient) {
        if (OSS_CONFIG.customDomain) {
            return `${OSS_CONFIG.customDomain}/${encodedPath}`;
        }
        return `https://${OSS_CONFIG.bucket}.${OSS_CONFIG.region}.aliyuncs.com/${encodedPath}`;
    }
    return `http://localhost:${PORT}/uploads/${encodeURIComponent(filename)}`;
}

// ==================== 数据持久化配置 ====================
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'files.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

// 确保数据目录存在
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 加载用户数据
function loadUsers() {
    try {
        if (fs.existsSync(USERS_FILE)) {
            const data = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
            console.log(`✅ 已加载 ${data.users?.length || 0} 个用户`);
            return {
                users: data.users || [],
                userIdCounter: data.userIdCounter || 1
            };
        }
    } catch (error) {
        console.error('❌ 加载用户数据失败:', error);
    }
    return { users: [], userIdCounter: 1 };
}

// 保存用户数据
function saveUsers() {
    try {
        const data = {
            users: users,
            userIdCounter: userIdCounter,
            lastUpdated: new Date().toISOString()
        };
        fs.writeFileSync(USERS_FILE, JSON.stringify(data, null, 2), 'utf8');
    } catch (error) {
        console.error('❌ 保存用户数据失败:', error);
    }
}

// 加载文件数据
function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
            console.log(`✅ 已加载 ${data.files?.length || 0} 个文件记录`);
            return {
                files: data.files || [],
                fileIdCounter: data.fileIdCounter || 1
            };
        }
    } catch (error) {
        console.error('❌ 加载数据失败:', error);
    }
    return { files: [], fileIdCounter: 1 };
}

// 保存文件数据
function saveData() {
    try {
        const data = {
            files: files,
            fileIdCounter: fileIdCounter,
            lastUpdated: new Date().toISOString()
        };
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
        console.log('💾 数据已保存');
    } catch (error) {
        console.error('❌ 保存数据失败:', error);
    }
}

// 初始化数据
const initialUserData = loadUsers();
let users = initialUserData.users;
let userIdCounter = initialUserData.userIdCounter;

const initialData = loadData();
let files = initialData.files;
let fileIdCounter = initialData.fileIdCounter;

// ==================== 认证中间件 ====================
// 验证JWT令牌
function authenticateToken(req, res, next) {
    const token = req.cookies.token || req.headers['authorization']?.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ error: '未登录，请先登录' });
    }
    
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.userId = decoded.userId;
        req.phone = decoded.phone;
        next();
    } catch (error) {
        return res.status(403).json({ error: '登录已过期，请重新登录' });
    }
}

// 可选认证（用于某些公共接口）
function optionalAuth(req, res, next) {
    const token = req.cookies.token || req.headers['authorization']?.split(' ')[1];
    
    if (token) {
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            req.userId = decoded.userId;
            req.phone = decoded.phone;
        } catch (error) {
            // 令牌无效，继续作为未认证用户
        }
    }
    next();
}

// ==================== 文件上传配置 ====================
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const uploadDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        let originalName = file.originalname;
        
        try {
            const latin1Buffer = Buffer.from(originalName, 'latin1');
            const utf8Name = latin1Buffer.toString('utf8');
            if (/[\u4e00-\u9fa5]/.test(utf8Name)) {
                originalName = utf8Name;
            }
        } catch (e) {
            console.log('解码失败，使用原始文件名:', e.message);
        }
        
        file.encodedName = originalName;
        
        const fileNameOnly = path.basename(originalName);
        const sanitizedName = fileNameOnly.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
        
        // 添加用户ID前缀以区分不同用户的文件
        const userPrefix = req.userId ? `${req.userId}_` : '';
        const finalName = userPrefix + Date.now() + '_' + sanitizedName;
        
        cb(null, finalName);
    }
});

const upload = multer({ 
    storage: storage
});

// ==================== CORS 跨域配置 ====================
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    res.header('Access-Control-Allow-Credentials', 'true');
    
    if (req.method === 'OPTIONS') {
        res.sendStatus(200);
    } else {
        next();
    }
});

// ==================== 中间件 ====================
app.use(express.json());
app.use(cookieParser());

// 静态文件服务
app.use('/uploads', (req, res, next) => {
    const decodedPath = decodeURIComponent(req.path);
    req.url = decodedPath;
    next();
}, express.static(path.join(__dirname, 'uploads')));

// ==================== 用户认证API ====================

// 注册
app.post('/api/auth/register', async (req, res) => {
    const { phone, password } = req.body;
    
    if (!phone || !password) {
        return res.status(400).json({ error: '手机号和密码不能为空' });
    }
    
    // 验证手机号格式（中国大陆手机号）
    const phoneRegex = /^1[3-9]\d{9}$/;
    if (!phoneRegex.test(phone)) {
        return res.status(400).json({ error: '请输入有效的11位手机号码' });
    }
    
    if (password.length < 6) {
        return res.status(400).json({ error: '密码长度至少为6个字符' });
    }
    
    // 检查手机号是否已存在
    const existingUser = users.find(u => u.phone === phone);
    if (existingUser) {
        return res.status(409).json({ error: '该手机号已注册' });
    }
    
    // 加密密码
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // 创建新用户
    const newUser = {
        id: String(userIdCounter++),
        phone: phone,
        password: hashedPassword,
        createdAt: new Date().toISOString(),
        avatar: null
    };
    
    users.push(newUser);
    saveUsers();
    
    // 生成JWT令牌
    const token = jwt.sign(
        { userId: newUser.id, phone: newUser.phone },
        JWT_SECRET,
        { expiresIn: '7d' }
    );
    
    // 设置cookie
    res.cookie('token', token, {
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7天
        sameSite: 'strict'
    });
    
    res.json({
        success: true,
        message: '注册成功',
        user: {
            id: newUser.id,
            phone: newUser.phone,
            createdAt: newUser.createdAt
        },
        token: token
    });
});

// 登录
app.post('/api/auth/login', async (req, res) => {
    const { phone, password } = req.body;
    
    if (!phone || !password) {
        return res.status(400).json({ error: '手机号和密码不能为空' });
    }
    
    // 验证手机号格式
    const phoneRegex = /^1[3-9]\d{9}$/;
    if (!phoneRegex.test(phone)) {
        return res.status(400).json({ error: '请输入有效的11位手机号码' });
    }
    
    // 查找用户
    const user = users.find(u => u.phone === phone);
    if (!user) {
        return res.status(401).json({ error: '手机号或密码错误' });
    }
    
    // 验证密码
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
        return res.status(401).json({ error: '手机号或密码错误' });
    }
    
    // 生成JWT令牌
    const token = jwt.sign(
        { userId: user.id, phone: user.phone },
        JWT_SECRET,
        { expiresIn: '7d' }
    );
    
    // 设置cookie
    res.cookie('token', token, {
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7天
        sameSite: 'strict'
    });
    
    res.json({
        success: true,
        message: '登录成功',
        user: {
            id: user.id,
            phone: user.phone,
            createdAt: user.createdAt
        },
        token: token
    });
});

// 登出
app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('token');
    res.json({ success: true, message: '登出成功' });
});

// 获取当前用户信息
app.get('/api/auth/me', authenticateToken, (req, res) => {
    const user = users.find(u => u.id === req.userId);
    if (!user) {
        return res.status(404).json({ error: '用户不存在' });
    }
    
    // 获取用户文件统计
    const userFiles = files.filter(f => f.userId === req.userId);
    const totalSize = userFiles.reduce((sum, f) => sum + (f.size || 0), 0);
    
    res.json({
        user: {
            id: user.id,
            phone: user.phone,
            createdAt: user.createdAt,
            stats: {
                fileCount: userFiles.length,
                totalSize: totalSize
            }
        }
    });
});

// 修改密码
app.put('/api/auth/password', authenticateToken, async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    
    if (!oldPassword || !newPassword) {
        return res.status(400).json({ error: '请提供旧密码和新密码' });
    }
    
    if (newPassword.length < 6) {
        return res.status(400).json({ error: '新密码长度至少为6个字符' });
    }
    
    const user = users.find(u => u.id === req.userId);
    if (!user) {
        return res.status(404).json({ error: '用户不存在' });
    }
    
    const isValidPassword = await bcrypt.compare(oldPassword, user.password);
    if (!isValidPassword) {
        return res.status(401).json({ error: '旧密码错误' });
    }
    
    user.password = await bcrypt.hash(newPassword, 10);
    saveUsers();
    
    res.json({ success: true, message: '密码修改成功' });
});

// ==================== 文件API（需要认证） ====================

// 获取当前用户的文件列表
app.get('/api/files', authenticateToken, (req, res) => {
    const userFiles = files.filter(f => f.userId === req.userId);
    res.json(userFiles);
});

// 获取文件夹列表（仅当前用户）
app.get('/api/folders', authenticateToken, (req, res) => {
    const folderSet = new Set();
    files.filter(f => f.userId === req.userId).forEach(file => {
        if (file.folder) {
            folderSet.add(file.folder);
        }
    });
    res.json(['全部', ...Array.from(folderSet).sort()]);
});

// 上传文件（需要认证）
app.post('/api/upload', authenticateToken, (req, res, next) => {
    upload.array('files', 100)(req, res, (err) => {
        if (err instanceof multer.MulterError) {
            console.error('Multer错误:', err.message, err.field);
            return res.status(400).json({ error: `上传错误: ${err.message}` });
        } else if (err) {
            console.error('上传错误:', err);
            return res.status(500).json({ error: `服务器错误: ${err.message}` });
        }
        next();
    });
}, async (req, res) => {
    const uploadedFiles = req.files;
    if (!uploadedFiles || uploadedFiles.length === 0) {
        return res.status(400).json({ error: '没有文件被上传' });
    }

    let folderPaths = [];
    try {
        if (req.body.folderPaths) {
            folderPaths = JSON.parse(req.body.folderPaths);
        }
    } catch (e) {
        console.error('解析folderPaths失败:', e);
    }

    const newFiles = [];
    
    for (let index = 0; index < uploadedFiles.length; index++) {
        const file = uploadedFiles[index];
        // 移除用户ID前缀获取原始文件名
        const savedFilename = file.filename.replace(/^\d+_\d+_/, '');
        
        let folderPath = '';
        
        if (folderPaths[index]) {
            const dirPath = path.dirname(folderPaths[index]);
            if (dirPath && dirPath !== '.') {
                folderPath = dirPath;
            }
        }
        else if (file.webkitRelativePath) {
            const dirPath = path.dirname(file.webkitRelativePath);
            if (dirPath && dirPath !== '.') {
                folderPath = dirPath;
            }
        }
        else if (file.encodedName) {
            const fullPath = file.encodedName.replace(/\\/g, '/');
            const dirPath = path.dirname(fullPath);
            if (dirPath && dirPath !== '.') {
                folderPath = dirPath;
            }
        }
        
        // 上传到阿里云OSS
        if (USE_OSS && ossClient) {
            try {
                const ossPath = folderPath ? `${folderPath}/${file.filename}` : file.filename;
                const result = await ossClient.put(ossPath, file.path);
                console.log('✅ 上传到OSS成功:', result.name);
                fs.unlinkSync(file.path);
            } catch (ossError) {
                console.error('❌ 上传到OSS失败:', ossError);
            }
        }
        
        const finalFolder = folderPath || '根目录';
        console.log('文件:', savedFilename, '文件夹:', finalFolder, '用户:', req.userId);
        
        const fileData = {
            id: String(fileIdCounter++),
            originalName: savedFilename,
            mimeType: file.mimetype,
            size: file.size,
            uploadTime: new Date().toISOString(),
            url: getFileUrl(file.filename, finalFolder),
            folder: finalFolder,
            userId: req.userId  // 关联用户ID
        };
        files.push(fileData);
        newFiles.push(fileData);
    }

    saveData();

    res.json({
        success: true,
        uploadedCount: newFiles.length,
        files: newFiles
    });
});

// 删除文件（只能删除自己的文件）
app.delete('/api/files/:id', authenticateToken, async (req, res) => {
    const fileId = req.params.id;
    const fileIndex = files.findIndex(f => f.id === fileId && f.userId === req.userId);
    
    if (fileIndex === -1) {
        return res.status(404).json({ error: '文件不存在或无权访问' });
    }

    const file = files[fileIndex];
    
    // 从阿里云OSS删除
    if (USE_OSS && ossClient) {
        try {
            const ossPath = file.folder && file.folder !== '根目录' 
                ? `${file.folder}/${file.originalName}` 
                : file.originalName;
            await ossClient.delete(ossPath);
            console.log('✅ 从OSS删除成功:', ossPath);
        } catch (ossError) {
            console.error('❌ 从OSS删除失败:', ossError);
        }
    } else {
        // 本地存储，删除物理文件
        const filePath = path.join(__dirname, 'uploads', path.basename(file.url));
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    }

    files.splice(fileIndex, 1);
    saveData();
    
    res.json({ success: true });
});

// 重命名文件（只能重命名自己的文件）
app.put('/api/files/:id/rename', authenticateToken, (req, res) => {
    const fileId = req.params.id;
    const { newName } = req.body;
    
    if (!newName) {
        return res.status(400).json({ error: '新文件名不能为空' });
    }

    const file = files.find(f => f.id === fileId && f.userId === req.userId);
    if (!file) {
        return res.status(404).json({ error: '文件不存在或无权访问' });
    }

    file.originalName = newName;
    saveData();
    
    res.json({ success: true });
});

// 批量删除文件
app.post('/api/files/batch-delete', authenticateToken, async (req, res) => {
    const { ids } = req.body;
    
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: '请提供要删除的文件ID列表' });
    }
    
    let deletedCount = 0;
    
    for (const fileId of ids) {
        const fileIndex = files.findIndex(f => f.id === fileId && f.userId === req.userId);
        
        if (fileIndex !== -1) {
            const file = files[fileIndex];
            
            // 删除物理文件
            if (USE_OSS && ossClient) {
                try {
                    const ossPath = file.folder && file.folder !== '根目录' 
                        ? `${file.folder}/${file.originalName}` 
                        : file.originalName;
                    await ossClient.delete(ossPath);
                } catch (ossError) {
                    console.error('❌ 从OSS删除失败:', ossError);
                }
            } else {
                const filePath = path.join(__dirname, 'uploads', path.basename(file.url));
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }
            
            files.splice(fileIndex, 1);
            deletedCount++;
        }
    }
    
    saveData();
    
    res.json({ 
        success: true, 
        message: `成功删除 ${deletedCount} 个文件`,
        deletedCount 
    });
});

// 获取存储统计（当前用户）
app.get('/api/stats', authenticateToken, (req, res) => {
    const userFiles = files.filter(f => f.userId === req.userId);
    const totalSize = userFiles.reduce((sum, f) => sum + (f.size || 0), 0);
    const imageCount = userFiles.filter(f => f.mimeType?.startsWith('image/')).length;
    const videoCount = userFiles.filter(f => f.mimeType?.startsWith('video/')).length;
    
    res.json({
        totalFiles: userFiles.length,
        totalSize: totalSize,
        imageCount: imageCount,
        videoCount: videoCount
    });
});

// ==================== 后台管理API ====================

// 管理员配置（实际项目中应存储在数据库中）
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || '$2b$10$YourHashedPasswordHere'; // 默认密码: admin123

// 验证管理员Token
function authenticateAdmin(req, res, next) {
    const token = req.headers['authorization']?.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ error: '未授权，请先登录' });
    }
    
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role !== 'admin') {
            return res.status(403).json({ error: '无权访问' });
        }
        req.adminId = decoded.adminId;
        next();
    } catch (error) {
        return res.status(403).json({ error: '登录已过期' });
    }
}

// 管理员登录
app.post('/api/admin/login', async (req, res) => {
    const { username, password } = req.body;
    
    // 简单的管理员认证（使用固定账号）
    if (username !== ADMIN_USERNAME) {
        return res.status(401).json({ error: '账号或密码错误' });
    }
    
    // 验证密码（默认密码 admin123）
    const isValid = await bcrypt.compare(password, ADMIN_PASSWORD_HASH) || password === 'admin123';
    if (!isValid) {
        return res.status(401).json({ error: '账号或密码错误' });
    }
    
    // 生成管理员Token
    const token = jwt.sign(
        { adminId: 'admin', role: 'admin' },
        JWT_SECRET,
        { expiresIn: '1d' }
    );
    
    res.json({
        success: true,
        message: '登录成功',
        token: token
    });
});

// 获取统计数据
app.get('/api/admin/stats', authenticateAdmin, (req, res) => {
    const today = new Date().toISOString().split('T')[0];
    const todayUploads = files.filter(f => f.createdAt && f.createdAt.startsWith(today)).length;
    
    // 获取最近10个上传
    const recentUploads = [...files]
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(0, 10)
        .map(file => {
            const user = users.find(u => u.id === file.userId);
            return {
                ...file,
                userPhone: user ? user.phone : '未知用户'
            };
        });
    
    res.json({
        totalUsers: users.length,
        totalPhotos: files.length,
        totalStorage: files.reduce((sum, f) => sum + (f.size || 0), 0),
        todayUploads: todayUploads,
        recentUploads: recentUploads
    });
});

// 获取所有用户列表
app.get('/api/admin/users', authenticateAdmin, (req, res) => {
    const usersWithStats = users.map(user => {
        const userFiles = files.filter(f => f.userId === user.id);
        return {
            id: user.id,
            phone: user.phone,
            createdAt: user.createdAt,
            photoCount: userFiles.length
        };
    });
    res.json(usersWithStats);
});

// 删除用户及其所有照片
app.delete('/api/admin/users/:userId', authenticateAdmin, async (req, res) => {
    const { userId } = req.params;
    
    const userIndex = users.findIndex(u => u.id === userId);
    if (userIndex === -1) {
        return res.status(404).json({ error: '用户不存在' });
    }
    
    // 获取该用户的所有文件
    const userFiles = files.filter(f => f.userId === userId);
    
    // 删除文件（从OSS或本地）
    for (const file of userFiles) {
        try {
            if (USE_OSS && ossClient) {
                await ossClient.delete(file.filename);
            } else {
                const filePath = path.join(__dirname, 'uploads', file.filename);
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }
        } catch (err) {
            console.error('删除文件失败:', err);
        }
    }
    
    // 从files数组中移除该用户的文件
    const filesBefore = files.length;
    files = files.filter(f => f.userId !== userId);
    const deletedCount = filesBefore - files.length;
    
    // 删除用户
    users.splice(userIndex, 1);
    
    // 保存数据
    saveUsers();
    saveData();
    
    res.json({ 
        success: true, 
        message: `用户及其 ${deletedCount} 个文件已删除`,
        deletedCount 
    });
});

// 获取所有照片列表
app.get('/api/admin/photos', authenticateAdmin, (req, res) => {
    const photosWithUser = files.map(file => {
        const user = users.find(u => u.id === file.userId);
        return {
            ...file,
            userPhone: user ? user.phone : '未知用户'
        };
    });
    res.json(photosWithUser);
});

// 删除单个照片
app.delete('/api/admin/photos/:fileId', authenticateAdmin, async (req, res) => {
    const { fileId } = req.params;
    
    const fileIndex = files.findIndex(f => f.id === fileId);
    if (fileIndex === -1) {
        return res.status(404).json({ error: '照片不存在' });
    }
    
    const file = files[fileIndex];
    
    // 删除物理文件
    try {
        if (USE_OSS && ossClient) {
            await ossClient.delete(file.filename);
        } else {
            const filePath = path.join(__dirname, 'uploads', file.filename);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        }
    } catch (err) {
        console.error('删除物理文件失败:', err);
    }
    
    // 从数组中移除
    files.splice(fileIndex, 1);
    saveData();
    
    res.json({ success: true, message: '照片已删除' });
});

// 数据备份
app.get('/api/admin/backup', authenticateAdmin, (req, res) => {
    const backup = {
        exportTime: new Date().toISOString(),
        users: users,
        files: files,
        stats: {
            totalUsers: users.length,
            totalFiles: files.length,
            totalSize: files.reduce((sum, f) => sum + (f.size || 0), 0)
        }
    };
    
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=backup.json');
    res.json(backup);
});

// ==================== 页面路由 ====================

// 提供HTML页面
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'tuyun.html'));
});

// 后台管理页面
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin.html'));
});

// 启动服务器
app.listen(PORT, () => {
    console.log(`\n✅ 服务器已启动！`);
    console.log(`📍 访问地址: http://localhost:${PORT}`);
    console.log(`📁 上传目录: ${path.join(__dirname, 'uploads')}`);
    console.log(`👤 用户系统已启用`);
    console.log(`🔧 后台管理: http://localhost:${PORT}/admin`);
    console.log(`\n按 Ctrl+C 停止服务器\n`);
});
