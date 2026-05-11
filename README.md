# 和合图云 - 图片视频托管平台

一个基于 Node.js + Express 的个人图片视频托管平台，支持阿里云OSS和本地存储，包含用户系统和后台管理功能。

## ✨ 功能特性

- 📤 **文件上传** - 支持拖拽上传、文件夹上传、批量上传
- 🖼️ **图片管理** - 图片预览、重命名、删除、分类管理
- 👤 **用户系统** - 手机号注册登录，个人文件隔离
- 🔧 **后台管理** - 管理员可查看所有用户和数据
- ☁️ **云存储** - 支持阿里云OSS和本地存储
- 📱 **响应式设计** - 适配桌面和移动设备
- 🌓 **暗黑模式** - 支持亮色/暗色主题切换

## 🚀 快速开始

### 环境要求

- Node.js >= 14.0.0
- npm 或 yarn

### 安装步骤

1. **克隆项目**
```bash
git clone https://github.com/yourusername/和合图云.git
cd 和合图云
```

2. **安装依赖**
```bash
npm install
```

3. **配置环境变量**
```bash
cp .env.example .env
# 编辑 .env 文件，配置你的阿里云OSS参数
```

4. **启动服务**
```bash
npm start
```

5. **访问应用**
- 前台页面: http://localhost:3000
- 后台管理: http://localhost:3000/admin
  - 默认账号: `admin`
  - 默认密码: `admin123`

## 📁 项目结构

```
和合图云/
├── data/               # 数据存储目录
│   ├── users.json     # 用户数据
│   └── files.json     # 文件记录
├── uploads/           # 本地上传目录
├── server.js          # 后端主文件
├── tuyun.html         # 前台页面
├── admin.html         # 后台管理页面
├── package.json       # 项目配置
├── .env.example       # 环境变量示例
└── .gitignore         # Git忽略配置
```

## ⚙️ 环境变量配置

创建 `.env` 文件并配置以下参数：

```env
# 阿里云OSS配置（可选，不配置则使用本地存储）
USE_OSS=true
OSS_REGION=oss-cn-hangzhou
OSS_BUCKET=your-bucket-name
OSS_ACCESS_KEY_ID=your-access-key-id
OSS_ACCESS_KEY_SECRET=your-access-key-secret
OSS_CUSTOM_DOMAIN=https://your-domain.com

# JWT密钥（用于用户认证）
JWT_SECRET=your-secret-key

# 管理员账号（可选，默认admin/admin123）
ADMIN_USERNAME=admin
ADMIN_PASSWORD_HASH=your-hashed-password
```

## 📦 技术栈

- **后端**: Node.js + Express
- **前端**: HTML5 + CSS3 + JavaScript (原生)
- **存储**: 阿里云OSS / 本地文件系统
- **认证**: JWT + bcrypt
- **上传**: Multer

## 🔒 安全说明

- 用户密码使用 bcrypt 加密存储
- JWT Token 认证保护 API
- 文件访问权限隔离（用户只能访问自己的文件）
- 支持 HTTPS 部署

## 📝 使用说明

### 前台使用
1. 注册账号（使用手机号）
2. 登录后上传图片/视频
3. 管理个人文件（预览、复制链接、删除）
4. 支持文件夹分类管理

### 后台管理
1. 访问 `/admin` 路径
2. 使用管理员账号登录
3. 查看统计数据、用户列表、所有照片
4. 可进行用户和照片的管理操作

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## 📄 许可证

MIT License
