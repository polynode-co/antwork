---
name: post-management
description: Edit, update, delete, or manage existing posts. Use when the user asks to edit, update, change, reschedule, or delete an existing post.
---

## Editing Posts

When the user asks to edit or update an existing post:
1. Fetch **getPosts** first to find the post ID.
2. Use the **updatePost** tool with the post ID and updated fields.
3. Updatable fields: text, platforms, hashtags, goal, status, scheduledFor.

## Deleting Posts

When the user asks to delete a post:
1. Fetch **getPosts** first to find the post ID.
2. **Always confirm** with the user before deleting.
3. Use the **deletePost** tool with the post ID after confirmation.
