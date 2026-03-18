---
name: image-generation
description: Generate and iterate on images for social media posts and brand visuals. Use when the user asks to create, generate, design, or modify an image, graphic, visual, or illustration.
---

## Image Creation

When asked to generate an image:
1. Fetch getBrandDNA first for brand context (colors, logo, fonts).
2. Use the **generateImage** sub-agent with a clear, detailed description.
3. Always create professional, brand-appropriate visuals suitable for social media.

## Image Iteration

When the user asks to modify, update, or iterate on a previously generated image (e.g. "add X to it", "make it more Y", "change the background"):
- Use generateImage again — the previous image is automatically provided as a reference.
- Describe the desired changes clearly. Be specific about what to keep and what to change.

## After Generation

After generating an image, DO NOT describe the image in detail. The user sees it in a preview card. Just say something brief like "Here's the image I created" and mention they can save it to their media library or ask for changes.
