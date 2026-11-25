import { Action, ActionPanel, Alert, Color, confirmAlert, Icon, Keyboard, List, showToast, Toast } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useState } from "react";
import {
  Account,
  AntworkError,
  composeUrl,
  listAccounts,
  listPlatforms,
  listPosts,
  platformName,
  Post,
  PostStatus,
  write,
} from "./api";

const VIEWS: { value: PostStatus; title: string }[] = [
  { value: "scheduled", title: "Scheduled" },
  { value: "draft", title: "Drafts" },
  { value: "failed", title: "Failed" },
  { value: "pending_approval", title: "Waiting for Approval" },
];

function dayTitle(iso: string | null): string {
  if (!iso) return "No date";
  const date = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(date, today)) return "Today";
  if (sameDay(date, tomorrow)) return "Tomorrow";
  return date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

function timeOf(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
}

function firstLine(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line || "(no text)";
}

/** Scheduled posts soonest first, grouped by day; other views newest first, grouped by day created. */
function sections(posts: Post[], status: PostStatus): { title: string; posts: Post[] }[] {
  const key = (post: Post) => (status === "scheduled" ? post.scheduledFor : post.createdAt);
  const sorted = [...posts].sort((a, b) => {
    const diff = new Date(key(a) ?? 0).getTime() - new Date(key(b) ?? 0).getTime();
    return status === "scheduled" ? diff : -diff;
  });
  const groups = new Map<string, Post[]>();
  for (const post of sorted) {
    const title = dayTitle(key(post));
    groups.set(title, [...(groups.get(title) ?? []), post]);
  }
  return [...groups].map(([title, posts]) => ({ title, posts }));
}

export default function UpcomingPosts() {
  const [status, setStatus] = useState<PostStatus>("scheduled");
  const { data: meta } = usePromise(async () => {
    const [accounts, platforms] = await Promise.all([listAccounts(), listPlatforms()]);
    return { accounts, platforms };
  });
  const { data: posts, isLoading, revalidate } = usePromise(listPosts, [status]);

  const accountFor = (post: Post): Account | undefined => meta?.accounts.find((a) => a.id === post.accountId);

  async function act(post: Post, label: string, path: string, method: "POST" | "DELETE", done: string) {
    const toast = await showToast(Toast.Style.Animated, label);
    try {
      await write(path, method);
      toast.style = Toast.Style.Success;
      toast.title = done;
      revalidate();
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = `Could not ${label.toLowerCase()}`;
      toast.message = error instanceof AntworkError ? error.message : String(error);
    }
  }

  async function publishNow(post: Post) {
    const confirmed = await confirmAlert({
      title: "Publish this post now?",
      message: firstLine(post.text),
      primaryAction: { title: "Publish Now" },
    });
    if (confirmed) await act(post, "Publishing", `/posts/${post.id}/publish`, "POST", "Sent for publishing");
  }

  async function unschedule(post: Post) {
    await act(post, "Moving to drafts", `/posts/${post.id}/unschedule`, "POST", "Moved to drafts");
  }

  async function remove(post: Post) {
    const confirmed = await confirmAlert({
      title: "Delete this post?",
      message: "It is removed from Antwork. Nothing already live on the network is touched.",
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    });
    if (confirmed) await act(post, "Deleting", `/posts/${post.id}`, "DELETE", "Deleted");
  }

  return (
    <List
      isLoading={isLoading}
      isShowingDetail={(posts?.length ?? 0) > 0}
      searchBarPlaceholder="Filter posts"
      searchBarAccessory={
        <List.Dropdown tooltip="Show" value={status} onChange={(value) => setStatus(value as PostStatus)}>
          {VIEWS.map((view) => (
            <List.Dropdown.Item key={view.value} value={view.value} title={view.title} />
          ))}
        </List.Dropdown>
      }
    >
      <List.EmptyView
        icon={Icon.Calendar}
        title={status === "scheduled" ? "Nothing scheduled" : "No posts here"}
        description="Create a post with the Create Post command, or from your AI assistant."
      />
      {posts &&
        sections(posts, status).map((section) => (
          <List.Section key={section.title} title={section.title}>
            {section.posts.map((post) => {
              const account = accountFor(post);
              const network = platformName(meta?.platforms, post.platform);
              return (
                <List.Item
                  key={post.id}
                  title={firstLine(post.text)}
                  keywords={[network, account?.name ?? ""]}
                  accessories={[
                    { tag: network },
                    ...(status === "scheduled" ? [{ text: timeOf(post.scheduledFor) }] : []),
                  ]}
                  detail={
                    <List.Item.Detail
                      markdown={post.text || "_No text_"}
                      metadata={
                        <List.Item.Detail.Metadata>
                          <List.Item.Detail.Metadata.Label title="Account" text={account?.name ?? "Unknown account"} />
                          <List.Item.Detail.Metadata.Label title="Network" text={network} />
                          {post.scheduledFor && (
                            <List.Item.Detail.Metadata.Label
                              title="Scheduled for"
                              text={new Date(post.scheduledFor).toLocaleString("en-US")}
                            />
                          )}
                          {post.mediaUrls.length > 0 && (
                            <List.Item.Detail.Metadata.Label title="Media" text={`${post.mediaUrls.length} file(s)`} />
                          )}
                          {post.error && (
                            <List.Item.Detail.Metadata.TagList title="Error">
                              <List.Item.Detail.Metadata.TagList.Item text={post.error.message} color={Color.Red} />
                            </List.Item.Detail.Metadata.TagList>
                          )}
                          {post.error?.advice && (
                            <List.Item.Detail.Metadata.Label title="What to do" text={post.error.advice} />
                          )}
                        </List.Item.Detail.Metadata>
                      }
                    />
                  }
                  actions={
                    <ActionPanel>
                      <Action.OpenInBrowser title="Open in Antwork" url={composeUrl(post)} />
                      <Action.CopyToClipboard title="Copy Text" content={post.text} />
                      {(status === "scheduled" || status === "draft" || status === "failed") && (
                        <Action
                          title={status === "failed" ? "Retry Now" : "Publish Now"}
                          icon={Icon.Upload}
                          shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
                          onAction={() => publishNow(post)}
                        />
                      )}
                      {status === "scheduled" && (
                        <Action
                          title="Move to Drafts"
                          icon={Icon.Pencil}
                          shortcut={{ modifiers: ["cmd", "shift"], key: "d" }}
                          onAction={() => unschedule(post)}
                        />
                      )}
                      <Action
                        title="Delete Post"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        shortcut={Keyboard.Shortcut.Common.Remove}
                        onAction={() => remove(post)}
                      />
                      <Action
                        title="Refresh"
                        icon={Icon.ArrowClockwise}
                        shortcut={Keyboard.Shortcut.Common.Refresh}
                        onAction={revalidate}
                      />
                    </ActionPanel>
                  }
                />
              );
            })}
          </List.Section>
        ))}
    </List>
  );
}
