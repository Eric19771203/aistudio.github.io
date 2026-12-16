# Demo image sources

The mirror pack in `assets/mirror/` was prepared for this project using the built-in image generation tool. The source brief specified a transparent, four-column photographic atlas of front-facing fictional adult models with matched pose and floor line: neutral tan athletic foundation, ivory tee with blue jeans and black shoes, navy top with olive trousers and white sneakers, and a fuller neutral foundation. The head, clothing, shoe, foundation and hand masks use a common registration space. The layered shoulder bag was outlined from the studio's opaque bag photo.

The studio interiors, the six full-body outfits and the primary character portrait were generated specifically for this project with the built-in Codex image generation tool. The photos depict a fictional adult character.

`loft.webp` depicts a sunlit city loft. `scene-2.webp` depicts a terracotta photographic studio. The six `look-*.webp` files contain independent full-body cutouts with alpha transparency. `face.webp` is cropped from the first generated look. Background removal for the final three cutouts used [U²-Net](https://github.com/xuebinqin/U-2-Net). The application ships the images and requires no segmentation model at runtime.

The five images in `extra/` were also generated for FORME. They depict a fictional male character, natural and smoky makeup studies, a black shoulder bag and narrow sunglasses. No external image service is needed to browse these references.
