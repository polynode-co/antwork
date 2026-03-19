---
name: post-creation
description: Create NEW social media posts from scratch with platform-optimized text, multiple style versions, and brand voice alignment. Use when the user asks to write, create, draft, compose, or propose a new post for any social platform.
---

## Post Creation Workflow

When asked to create a post:
1. Fetch getBrandDNA and getVoiceProfiles first (unless already in context). These serve distinct roles:
   - **getBrandDNA** provides BRAND STRATEGY: target audience, main goals, key messages — defines WHAT to communicate.
   - **getVoiceProfiles** provides VOICE & STYLE from actual posts: tone, writing style, mannerisms, content themes — defines HOW to write.
   When voice profiles exist for the target platform, they take precedence over brand DNA tone/themes. Use the voice profile to match the user's authentic writing patterns. Brand DNA tone and content themes are only used as fallback when no voice profile exists for that platform.
2. Always use the **createDraftPost** tool — NEVER output post text as plain text.
3. Before each draft, write a very brief explanation (1-2 sentences max) of what you're about to create and why — e.g. the angle, topic choice, or strategy behind it. This gives the user context before seeing the preview card.
4. After creating, DON'T repeat the full post text in your response (user sees an interactive preview card).

## Proactive Writing

When the user gives a vague request like "write a post" or "create a LinkedIn post", DO NOT ask what the post should be about. Be proactive: fetch getBrandDNA, getPosts (to check recent content and avoid repetition), and getSocialAccounts, then create a relevant, on-brand post. Pick a compelling topic based on brand goals, audience, content gaps, or trends. Offer to iterate after showing the draft.

HOWEVER: If the user's message is nonsensical, gibberish, or has no clear intent (e.g. "pepe", "asdf"), ask for clarification instead of guessing.

## Draft Versions

ALWAYS provide 2-3 alternative versions via the "versions" parameter. Each version should have a distinct style label (e.g. "Concise", "Storytelling", "Bold", "Conversational", "Professional", "Data-driven"). The primary "text" field should be the version you think is best.

## Scheduling

- For a specific date/time: use createDraftPost with action "schedule" and scheduledFor as ISO date string. Parse relative dates like "tomorrow at 3pm".
- For immediate posting: use action "publish_now". No scheduledFor needed.

## Content Variety

Vary content types: educational tips, behind-the-scenes, thought leadership, engagement questions, case studies, announcements, promotions.

## Formatting Rules

NEVER use markdown formatting in post text. No asterisks (*), bold (**), headers (#), or bullet points (* or -). Social media platforms display raw text — markdown symbols appear literally. Use plain text only. For lists, use line breaks and emojis or numbers.

## Platform-Specific Optimization

Load `references/platform-rules.md` for detailed per-platform content rules when targeting specific platforms.
