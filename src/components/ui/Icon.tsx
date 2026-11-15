import type { SVGProps } from "react";

export type IconName =
  | "folder"
  | "folder-open"
  | "folder-plus"
  | "file"
  | "file-plus"
  | "file-code"
  | "search"
  | "git"
  | "terminal"
  | "settings"
  | "sparkles"
  | "plus"
  | "refresh"
  | "close"
  | "chevron-right"
  | "check"
  | "alert"
  | "save"
  | "trash"
  | "copy"
  | "edit"
  | "sun"
  | "moon"
  | "panel-left"
  | "panel-bottom"
  | "box"
  | "plug"
  | "shield"
  | "keyboard"
  | "sliders"
  | "command"
  | "info";

interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
}

/** Hand-drawn stroke icon set: no icon-font dependency, scales cleanly. */
export function Icon({ name, size = 16, ...rest }: IconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...rest,
  };

  switch (name) {
    case "folder":
      return (
        <svg {...common}>
          <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2c.5 0 1 .2 1.4.6L11.8 7H18.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z" />
        </svg>
      );
    case "folder-open":
      return (
        <svg {...common}>
          <path d="M3 8V7a2 2 0 0 1 2-2h3.6c.5 0 1 .2 1.4.5L11.6 7H18a2 2 0 0 1 2 2v1" />
          <path d="M3.5 10h17.2a1 1 0 0 1 .97 1.24l-1.5 6A2 2 0 0 1 18.2 19H5.5a2 2 0 0 1-2-1.8L2.6 11.2A1 1 0 0 1 3.5 10z" />
        </svg>
      );
    case "folder-plus":
      return (
        <svg {...common}>
          <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2c.5 0 1 .2 1.4.6L11.8 7H18.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z" />
          <path d="M12 11v5M9.5 13.5h5" />
        </svg>
      );
    case "command":
      return (
        <svg {...common}>
          <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />
        </svg>
      );
    case "file":
      return (
        <svg {...common}>
          <path d="M13.5 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
          <path d="M13.5 3.5V8.5h5" />
        </svg>
      );
    case "file-plus":
      return (
        <svg {...common}>
          <path d="M13.5 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
          <path d="M13.5 3.5V8.5h5M12 12v4M10 14h4" />
        </svg>
      );
    case "file-code":
      return (
        <svg {...common}>
          <path d="M13.5 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
          <path d="M13.5 3.5V8.5h5M9.8 13l-1.6 1.8 1.6 1.8M14.2 13l1.6 1.8-1.6 1.8" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
      );
    case "git":
      return (
        <svg {...common}>
          <circle cx="6.5" cy="5.5" r="2" />
          <circle cx="6.5" cy="18.5" r="2" />
          <circle cx="17.5" cy="8" r="2" />
          <path d="M6.5 7.5v9M17.5 10c0 3.6-3.4 4.2-6 4.2H9" />
        </svg>
      );
    case "terminal":
      return (
        <svg {...common}>
          <path d="m5 8 4 4-4 4M12.5 16H19" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2.8" />
          <path d="M12 3.5v2M12 18.5v2M4.6 7.8l1.7 1M17.7 15.2l1.7 1M4.6 16.2l1.7-1M17.7 8.8l1.7-1M3.5 12h2M18.5 12h2" />
        </svg>
      );
    case "sliders":
      return (
        <svg {...common}>
          <path d="M4 7h6M14 7h6M4 12h11M19 12h1M4 17h3M11 17h9" />
          <circle cx="12" cy="7" r="1.6" />
          <circle cx="17" cy="12" r="1.6" />
          <circle cx="8.5" cy="17" r="1.6" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...common}>
          <path d="m12 3.5 1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z" />
          <path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
        </svg>
      );
    case "plus":
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <path d="M20 11.5A8 8 0 1 0 17.7 17M20 5.5v6h-6" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
        </svg>
      );
    case "chevron-right":
      return (
        <svg {...common}>
          <path d="m9.5 6 6 6-6 6" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="m5 12.5 4.5 4.5L19 6.5" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <path d="M12 4.5 21 20H3z" />
          <path d="M12 10v4.2M12 17.2v.2" />
        </svg>
      );
    case "save":
      return (
        <svg {...common}>
          <path d="M5 4.5h11L19.5 8v11.5H5z" />
          <path d="M8.5 4.5v5h7v-5M8.5 19v-6h7v6" />
        </svg>
      );
    case "trash":
      return (
        <svg {...common}>
          <path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 12.2h9.2L17.5 7" />
          <path d="M10.5 10.5v5.5M13.5 10.5v5.5" />
        </svg>
      );
    case "copy":
      return (
        <svg {...common}>
          <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
          <path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
        </svg>
      );
    case "edit":
      return (
        <svg {...common}>
          <path d="M4 20h4L19 9l-4-4L4 16z" />
          <path d="m14.5 5.5 4 4" />
        </svg>
      );
    case "sun":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.5 8.5 0 1 0 10.2 10.2z" />
        </svg>
      );
    case "panel-left":
      return (
        <svg {...common}>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <path d="M9.5 4.5v15" />
        </svg>
      );
    case "panel-bottom":
      return (
        <svg {...common}>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <path d="M3.5 14.5h17" />
        </svg>
      );
    case "box":
      return (
        <svg {...common}>
          <path d="M4 8.2 12 4l8 4.2v7.6L12 20l-8-4.2z" />
          <path d="M4 8.2 12 12.4l8-4.2M12 12.4V20" />
        </svg>
      );
    case "plug":
      return (
        <svg {...common}>
          <path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 0 1-11 0zM12 16.5V21" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 3.5 19 6v5.5c0 4.3-3 7.5-7 9-4-1.5-7-4.7-7-9V6z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "keyboard":
      return (
        <svg {...common}>
          <rect x="3" y="6.5" width="18" height="11" rx="2" />
          <path d="M6.5 10h.2M9.5 10h.2M12.5 10h.2M15.5 10h.2M18 10h.2M8 14h8" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5.5M12 8.2v.2" />
        </svg>
      );
    default:
      return null;
  }
}
