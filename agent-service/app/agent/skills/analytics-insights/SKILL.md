---
name: analytics-insights
description: Analyze workspace performance, post metrics, brand identity, voice profiles, and content strategy. Use when the user asks about post performance, engagement stats, brand voice, audience, goals, connected platforms, or workspace settings.
---

## Available Data

Use the right tools based on the question:
- **getBrandDNA**: Brand voice, tone, audience, goals, key messages, identity
- **getVoiceProfiles**: Per-platform voice analysis from actual post history (tone, style, content themes, hashtag patterns)
- **getPosts**: Recent posts with metrics (likes, comments, shares, impressions, status, platforms)
- **getPostStats**: Aggregated workspace stats (total count, breakdown by status/platform)
- **getSocialAccounts**: Connected platforms and account health status
- **getWorkspaceSettings**: Workspace config, posting schedule, timezone, enabled platforms

## Analysis Guidelines

- Combine multiple tools for comprehensive analysis (e.g., brand + accounts + stats for a full content strategy review)
- Provide actionable, specific insights based on real workspace data
- When brand DNA is empty or minimal (social-first workspace), rely on voice profiles instead
- getBrandDNA = WHAT to communicate (strategy); getVoiceProfiles = HOW it sounds (authentic patterns)
