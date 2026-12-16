# FORME Studio · AI 造型工作台

FORME 面向 AI 漫剧、短片和角色设计。用角色、服装、妆容、场景、道具和姿势建立可复用的造型，再把挑好的搭配交给生图服务。

- [产品首页与演示短片](https://eric19771203.github.io/aistudio.github.io/)
- [打开在线试衣台](https://eric19771203.github.io/aistudio.github.io/studio.html)
- [下载 Windows 本地完整版](https://eric19771203.github.io/aistudio.github.io/downloads/forme-studio.zip)

## 第一次使用

1. 在「服装造型」点一套内置服装。打开「角色面孔」切换人物，衣服会保留。可以在舞台拖动角色，点「归位」恢复位置。
2. 打开「分件试衣镜」，替换头、上装、下装、套装、鞋或配饰。配饰可以移动、旋转、缩放和调整前后层，完成后点「应用搭配」。
3. 导入自有素材时，普通服装、妆容、场景、道具和姿势可存为参考图。试穿用的衣服先选「制成试穿件」，按肩线、腰线或鞋底校准。角色照片校准双眼，保留头部与短颈。优先用正面、单人、无遮挡的照片。
4. 点「保存造型」存入造型册，或导出 PNG 搭配板。需要正式成图时，点「生成定装图」核对参考图，可从「更多操作 → 定装任务」找回任务并导入成图。

## 在线与本地能力

| 功能 | GitHub Pages 在线版 | Windows 本地版 |
| --- | --- | --- |
| 样片换装、分件试穿、造型保存和 PNG 导出 | 支持 | 支持 |
| 透明素材、手动描边和定位校准 | 支持 | 支持 |
| ChatGPT、Gemini、千问网页交接 | 手动提交和导回 | 手动提交和导回 |
| 自动去背景、服装和人脸提取 | 本地版提供 | 安装可选模型后使用 |
| 图像 API 直连与 ComfyUI | 本地版提供 | 支持 |

现有二维试衣镜基于正面站姿。姿势参考会随造型保存并参与定装任务，坐姿或侧面的衣物遮挡和褶皱由定装模型处理。尺码和松紧度需用实物或测量判断。

## 本地版安装

1. 安装 Python 3.9 或更新版本，解压 ZIP，双击 `Start Studio.cmd`。也可以在解压目录运行 `python serve.py`，访问 `http://127.0.0.1:8771/`。
2. 需要自动标准化时，运行 `python -m pip install pillow numpy onnxruntime`，再运行 `python mirror_extract.py` 下载并校验可选 CPU 模型。浏览样片和手动描边可直接使用。
3. 打开「模型设置」选择生成方式。网页账号方式会准备图片和提示词，由你在服务商网站提交。API 方式在本地工作台直接提交，按服务商规则计费。

| 提供商 | 配置方式 |
| --- | --- |
| APIMart | 选「APIMart GPT Image 2」模板，确认地址 `https://api.apimart.ai/v1` 和模型 `gpt-image-2`，填自己的会话密钥，检测后保存。 |
| Gemini API | 选「Gemini 官方」模板，粘贴会话密钥，并确认当前账号可用的图像模型 ID。 |
| OpenAI 与第三方兼容服务 | 选择 `OpenAI Images Edits` 协议，填服务商给出的 HTTPS 基础地址、兼容图像编辑的模型 ID 和会话密钥。 |
| ComfyUI | 启动自己的本机 ComfyUI，填写地址并检测。内置 Qwen 工作流所需权重见本地 ZIP 中的 `AI-WORKFLOW.md`。 |

API 密钥由本地服务为当前浏览器会话临时保管，服务重启后需要重新输入。素材、匹配结果、草稿和造型存储在使用中的浏览器，在线和本地地址各有一套库。清除站点数据会移除这套库，原图和重要成品请另外保留。

## 部署与素材来源

网站由静态文件组成。在 GitHub 的 **Settings → Pages** 选择 **Deploy from a branch**，使用 `main` 和 `/(root)`。`index.html` 是官网，`studio.html` 是在线工作台。`downloads/forme-studio.zip` 包含 Python 服务和工作流。发布设置见 [GitHub Pages 官方指南](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

发布包内置示例为本项目制作，人物是虚构角色。详细来源见 [基础素材](assets/SOURCES.md) 和 [追加服装](assets/wardrobe/SOURCES.md)。
