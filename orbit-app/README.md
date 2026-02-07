# Orbit Simulation Demo

一个使用 Rust WASM 物理引擎和 React Three Fiber 的轨道模拟应用。

## 功能特性

- **轨道模拟**：真实的太阳系（太阳、地球、月球、航天器）
- **物理引擎**：使用 Rust WASM 实现的高性能 N 体模拟
- **相机控制**：支持自由相机和跟随目标物体
- **轨迹显示**：显示物体运动轨迹
- **预测显示**：预测航天器未来轨道
- **参考系切换**：可切换坐标系原点（世界/太阳/地球/月球/航天器）

## 技术栈

- **前端**：React 18 + TypeScript
- **3D 渲染**：Three.js + React Three Fiber
- **物理引擎**：Rust (wasm-bindgen)
- **构建工具**：Vite

## 使用方法

### 开发

```bash
cd orbit-app
npm install
npm run dev
```

### 构建

```bash
cd orbit-app
npm run build
```

## 项目结构

```
orbit-app/
├── src/
│   ├── App.tsx          # 主应用组件
│   ├── main.tsx         # 应用入口
│   └── index.html        # HTML 模板
├── public/                # 静态资源
├── pkg/                    # 编译的 WASM 文件
├── index.html              # Vite 开发服务器入口
└── package.json           # 项目依赖
```

## License

MIT