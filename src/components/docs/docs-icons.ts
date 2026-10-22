import {
  ImageUp,
  Rocket,
  PencilLine,
  BadgeCheck,
  BookOpen,
  Building2,
  ChartColumn,
  ChartLine,
  Image,
  Link2,
  ImageOff,
  Braces,
  Gauge,
  Globe,
  KeyRound,
  LifeBuoy,
  List,
  Plug,
  PlusSquare,
  Repeat,
  PenLine,
  Ruler,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  UserRound,
  TriangleAlert,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react'

/**
 * One icon per docs page, keyed by the page's `key` in `docs-surfaces.ts`.
 *
 * Its own module because the sidebar and search palette are client components
 * and `docs-surfaces.ts` imports the whole message catalogue. The server hands
 * them a key; they look the icon up here.
 */
export const DOCS_ICON = {
  index: BookOpen,
  quickstart: Zap,
  mcp: Plug,
  mcpAuth: ShieldCheck,
  mcpTools: Wrench,
  mcpTroubleshooting: LifeBuoy,
  api: Braces,
  apiKeys: KeyRound,
  apiCreate: Send,
  apiGet: Search,
  apiList: List,
  apiDelete: Trash2,
  apiUpdate: PencilLine,
  apiSend: Rocket,
  apiAccounts: Users,
  apiAccount: UserRound,
  apiWorkspaces: Building2,
  apiWorkspaceCreate: PlusSquare,
  apiWorkspaceUpdate: PenLine,
  apiConnectUrls: Link2,
  apiPlatforms: Ruler,
  apiPerformance: ChartColumn,
  apiDaily: ChartLine,
  apiMedia: Image,
  apiMediaUpload: ImageUp,
  apiMediaDelete: ImageOff,
  apiIdempotency: Repeat,
  apiErrors: TriangleAlert,
  cli: Terminal,
  skills: Sparkles,
  platforms: Globe,
  instagramProfessional: BadgeCheck,
  limits: Gauge,
} satisfies Record<string, LucideIcon>

export function docsIcon(key: string): LucideIcon {
  return (DOCS_ICON as Record<string, LucideIcon>)[key] ?? BookOpen
}
