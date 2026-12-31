import { Action, ActionPanel, Form, Icon, open, showToast, Toast, useNavigation } from "@raycast/api";
import { FormValidation, useForm, usePromise } from "@raycast/utils";
import {
  Account,
  AntworkError,
  listAccounts,
  listPlatforms,
  listWorkspaces,
  platformName,
  PostResult,
  write,
} from "./api";

type When = "draft" | "schedule" | "now";

type FormValues = {
  accountId: string;
  text: string;
  when: string;
  scheduledFor: Date | null;
};

/** TikTok needs per-post choices and these need a file: both are finished in Antwork, so they save as drafts. */
const DRAFT_ONLY_REASON: Record<string, string> = {
  tiktok: "TikTok posts need a video or photos and your TikTok choices, so this saves a draft to finish in Antwork.",
};

function inAnHour(): Date {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(0, 0, 0);
  return date;
}

export default function CreatePost() {
  const { pop } = useNavigation();
  const { data, isLoading } = usePromise(async () => {
    const [workspaces, accounts, platforms] = await Promise.all([listWorkspaces(), listAccounts(), listPlatforms()]);
    return { workspaces, accounts: accounts.filter((account) => account.active), platforms };
  });

  const { handleSubmit, itemProps, values } = useForm<FormValues>({
    initialValues: { when: "draft", scheduledFor: inAnHour() },
    validation: {
      accountId: FormValidation.Required,
      text: (value) => {
        if (!value?.trim()) return "Write the post first";
        const limit = limitFor(values.accountId);
        if (limit && value.length > limit) return `${value.length}/${limit}: over this network's limit`;
      },
      scheduledFor: (value) => {
        if (values.when !== "schedule") return;
        if (!value) return "Pick a time";
        if (value.getTime() < Date.now()) return "Pick a time in the future";
      },
    },
    async onSubmit(form) {
      const account = accountFor(form.accountId);
      if (!account) return;
      const when: When = draftOnly(account) ? "draft" : (form.when as When);
      const toast = await showToast(Toast.Style.Animated, when === "now" ? "Publishing" : "Saving");
      try {
        const body: Record<string, unknown> = {
          workspaceId: account.workspaceId,
          accounts: [account.id],
          text: form.text,
        };
        if (when === "draft") body.draft = true;
        if (when === "schedule" && form.scheduledFor) body.scheduledFor = form.scheduledFor.toISOString();
        const result = await write<{ posts: PostResult[] }>("/posts", "POST", body);
        const post = result.posts[0];
        if (!post || post.status !== "accepted") {
          toast.style = Toast.Style.Failure;
          toast.title = "Antwork refused the post";
          toast.message = post?.message ?? post?.reason ?? undefined;
          return;
        }
        toast.style = Toast.Style.Success;
        toast.title = when === "draft" ? "Draft saved" : when === "schedule" ? "Scheduled" : "Sent for publishing";
        if (post.editUrl) {
          const editUrl = post.editUrl;
          toast.primaryAction = { title: "Open in Antwork", onAction: () => open(editUrl) };
        }
        pop();
      } catch (error) {
        toast.style = Toast.Style.Failure;
        toast.title = "Could not save the post";
        toast.message = error instanceof AntworkError ? error.message : String(error);
      }
    },
  });

  function accountFor(id: string | undefined): Account | undefined {
    return data?.accounts.find((account) => account.id === id);
  }

  function limitFor(accountId: string | undefined): number | null {
    const account = accountFor(accountId);
    return data?.platforms.find((p) => p.id === account?.platform)?.text.limit ?? null;
  }

  function draftOnly(account: Account): string | null {
    if (DRAFT_ONLY_REASON[account.platform]) return DRAFT_ONLY_REASON[account.platform];
    const platform = data?.platforms.find((p) => p.id === account.platform);
    if (platform?.media.required) {
      return `${platform.name} posts need an image or video, so this saves a draft. Add the file in Antwork.`;
    }
    return null;
  }

  const account = accountFor(values.accountId);
  const limit = limitFor(values.accountId);
  const draftOnlyReason = account ? draftOnly(account) : null;
  const multipleWorkspaces = (data?.workspaces.length ?? 0) > 1;

  return (
    <Form
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            icon={Icon.Check}
            title={
              draftOnlyReason || values.when === "draft"
                ? "Save Draft"
                : values.when === "schedule"
                  ? "Schedule Post"
                  : "Publish Now"
            }
            onSubmit={handleSubmit}
          />
          <Action.OpenInBrowser title="Connect an Account in Antwork" url="https://antwork.io/home" />
        </ActionPanel>
      }
    >
      <Form.Dropdown title="Account" {...itemProps.accountId}>
        {data?.workspaces.map((workspace) => {
          const accounts = data.accounts.filter((a) => a.workspaceId === workspace.id);
          if (accounts.length === 0) return null;
          return (
            <Form.Dropdown.Section key={workspace.id} title={multipleWorkspaces ? workspace.name : undefined}>
              {accounts.map((a) => (
                <Form.Dropdown.Item
                  key={a.id}
                  value={a.id}
                  title={`${a.name} · ${platformName(data.platforms, a.platform)}`}
                  keywords={[a.platform, a.handle ?? "", workspace.name]}
                />
              ))}
            </Form.Dropdown.Section>
          );
        })}
      </Form.Dropdown>
      {data && data.accounts.length === 0 && (
        <Form.Description text="No connected accounts yet. Connect one in Antwork first (Cmd+K)." />
      )}
      <Form.TextArea
        title="Post"
        placeholder="What do you want to say?"
        info={
          limit ? `${platformName(data?.platforms, account?.platform ?? null)} allows ${limit} characters.` : undefined
        }
        {...itemProps.text}
      />
      {limit !== null && <Form.Description text={`${values.text?.length ?? 0}/${limit}`} />}
      {draftOnlyReason ? (
        <Form.Description title="When" text={draftOnlyReason} />
      ) : (
        <Form.Dropdown title="When" {...itemProps.when}>
          <Form.Dropdown.Item value="draft" title="Save as Draft" icon={Icon.Pencil} />
          <Form.Dropdown.Item value="schedule" title="Schedule" icon={Icon.Calendar} />
          <Form.Dropdown.Item value="now" title="Publish Now" icon={Icon.Upload} />
        </Form.Dropdown>
      )}
      {!draftOnlyReason && values.when === "schedule" && <Form.DatePicker title="Time" {...itemProps.scheduledFor} />}
    </Form>
  );
}
