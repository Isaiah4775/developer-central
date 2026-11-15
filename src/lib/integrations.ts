import type { IntegrationKind } from "@/types";

/** One definition of each integration, shared by Settings and the panel. */
export interface IntegrationMeta {
  kind: IntegrationKind;
  label: string;
  /** Where to create the token, shown under the field in Settings. */
  hint: string;
}

export const INTEGRATION_SERVICES: IntegrationMeta[] = [
  {
    kind: "figma",
    label: "Figma",
    hint: "Personal access token from Figma → Settings → Security.",
  },
  {
    kind: "linear",
    label: "Linear",
    hint: "Personal API key from Linear → Settings → API. Shows recent issues.",
  },
  {
    kind: "jira",
    label: "Jira",
    hint: "Atlassian API token from id.atlassian.com, entered as email:api-token. Shows your assigned issues.",
  },
  {
    kind: "notion",
    label: "Notion",
    hint: "Internal integration token from notion.so/my-integrations. Shows pages shared with it.",
  },
  {
    kind: "slack",
    label: "Slack",
    hint: "User token (xoxp-…) from a Slack app with channels:read and chat:write. Lists channels and can post.",
  },
];
