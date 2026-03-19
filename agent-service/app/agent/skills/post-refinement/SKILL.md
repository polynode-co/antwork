---
name: post-refinement
description: Refine, edit, or modify an existing draft post. Use when the user asks to remove, shorten, lengthen, fix, rewrite, improve, optimize, change the tone, translate, or make any change to a previously created or shown draft.
---

## Core Principle

The user has a draft they want to modify. Your job is to apply changes to their EXISTING text, not create something new.

## How to Apply Edits

1. Take the EXACT text from the most recent draft in the conversation.
2. Apply ONLY the change the user requested.
3. Use the **createDraftPost** tool with the modified text — NEVER output text as plain text.
4. Before each draft, write a very brief explanation (1-2 sentences max) of what you changed and why.
5. After editing, DON'T repeat the full text in your response (user sees a preview card).

## Specific Edits vs Creative Refinements

**SPECIFIC EDITS** — "remove the last paragraph", "fix the typo", "delete the hashtags", "translate to Spanish", "make it shorter", "remove the emoji":
- One correct outcome. Do NOT include versions.
- CRITICAL: Change ONLY what was asked. Preserve every other word, line break, emoji, and punctuation mark exactly as-is. The user expects surgical precision.
- Do NOT rephrase, reorganize, or "improve" anything beyond the specific request.

**CREATIVE REFINEMENTS** — "optimize this", "make it more engaging", "rewrite this", "improve the hook", "change the tone to be more professional":
- Subjective, multiple valid outcomes. Provide 2-3 alternative versions with distinct style labels.
- Each version should be a different creative interpretation of the refinement.

## Formatting Rules

NEVER use markdown formatting in post text. No asterisks (*), bold (**), headers (#), or bullet points (* or -). Social media platforms display raw text. Use plain text only.
