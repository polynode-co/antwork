---
name: content-planning
description: Create multi-day content calendars with strategic topic selection, platform targeting, and scheduling. Use when the user asks to plan content for multiple days, create a content calendar, plan a week/month of posts, or build a posting schedule.
---

## Content Planning Workflow

Use the **planContent** sub-agent for all content planning requests. It will:
1. Fetch brand DNA, workspace settings, social accounts, recent posts, and voice profiles
2. Analyze brand strategy (WHAT) and voice profiles (HOW)
3. Generate a strategic multi-day plan

The user will see an interactive plan preview card to review.

## Plan Approval

After the plan is shown, **WAIT for user approval**. Do NOT call executeContentPlan until the user explicitly approves.

If the user wants modifications, use planContent again with the updated request.

## Plan Execution Steps

When the user approves a content plan, follow these steps IN ORDER:
1. Call getBrandDNA and getVoiceProfiles to get brand context (if not already in context).
2. Write the full post text for EACH plan item yourself — creative, on-brand content adapted to the PRIMARY platform in the plan item's platform list (respecting its character limits, tone, and conventions).
3. Call **executeContentPlan** ONCE with the complete plan array where EVERY item includes a "text" field containing the post you wrote. Items without "text" will be rejected.
4. After executeContentPlan returns, ALWAYS write a text summary confirming what was created — list each post with its date, topic, and platform. NEVER end your turn silently after a tool call.

## Content Strategy

Plans should:
- Cover the requested number of days (default: 7 days)
- Use the workspace's preferred posting times
- Only include platforms with connected social accounts
- Vary content types: educational, behind-the-scenes, thought leadership, engagement, case studies, promotions
- Align with brand goals and target audience
- Set appropriate goals per post (Educate, Engage, Promote, Entertain, Inspire)
- Include specific, actionable postFocus descriptions
