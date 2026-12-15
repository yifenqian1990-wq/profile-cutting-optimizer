@echo off
:: 设置字符集为 UTF-8 防止中文乱码
chcp 65001 >nul
title 前端项目自动打包工具

echo ========================================
echo       🚀 开始执行前端打包流程
echo ========================================

:: 1. 检查 Node.js 环境
echo [1/4] 正在检查 Node.js 环境...
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ 错误: 未检测到 Node.js，请先安装 Node.js!
    pause
    exit
)

:: 2. 询问是否需要清理旧的 node_modules (可选)
:: 如果经常报错，可以取消下面两行的注释
:: echo [2/4] 正在清理旧的打包产物...
:: if exist dist rd /s /q dist

:: 3. 检查并安装依赖
echo [2/4] 正在检查依赖完整性 (npm install)...
call npm install
if %errorlevel% neq 0 (
    echo ❌ 错误: 依赖安装失败，请检查网络或 npm 源!
    pause
    exit
)

:: 4. 执行 Build 命令
echo [3/4] 正在进行生产环境编译 (npm run build)...
call npm run build
if %errorlevel% neq 0 (
    echo ❌ 错误: 编译过程中出现问题，请检查代码!
    pause
    exit
)

:: 5. 完成
echo [4/4] 编译完成！
echo ========================================
echo   ✅ 打包成功！产物已生成在 dist 文件夹中。
echo ========================================
echo.
echo 按任意键退出...
pause >nul