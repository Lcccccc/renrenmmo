# 参与贡献

欢迎通过 GitHub Issue 和 Pull Request 改进 RenrenMMO。

提交贡献即表示你确认自己有权提供相关内容，并同意按照仓库根目录的 Apache License 2.0 授权该贡献。根据 Apache License 2.0 第 5 节，明确标注了其他授权条款的提交按其标注处理。

请勿提交密码、令牌、连接串、未经授权的代码或素材。引入第三方内容时，请在 Pull Request 中说明来源和许可证，并同步更新 `THIRD_PARTY_NOTICES.md`。

提交前请在仓库根目录运行：

```bash
pnpm typecheck
pnpm test
pnpm build
```

涉及服务器、协议或同步逻辑时，还应按照 `AGENTS.md` 运行机器人压测。涉及客户端画面和交互时，请同时检查桌面与手机尺寸。
