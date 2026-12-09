import { useEffect, useState } from "react";
import { COMMANDS } from "@/commands/registry";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { formatShortcut } from "@/lib/keys";
import { useAppStore } from "@/state/store";
import { usePluginStore } from "@/state/pluginStore";
import { INTEGRATION_SERVICES } from "@/lib/integrations";
import type {
  AccentName,
  AiProviderConfig,
  AiSettings,
  EditorSettings,
  Settings,
  TerminalSettings,
  RemoteProfile,
} from "@/types";
import { connectRemote, disconnectRemote, isDesktop, updateApp } from "@/services/backend";
import { clearProviderKey, hasProviderKey, saveProviderKey } from "@/services/ai";
import {
  MAX_PROVIDERS,
  moveProvider,
  PROVIDER_PRESETS,
  providerFromPreset,
  uniqueProviderId,
} from "@/lib/ai/providers";

type SectionId =
  | "appearance"
  | "editor"
  | "terminal"
  | "ai"
  | "integrations"
  | "remote"
  | "plugins"
  | "keyboard"
  | "security"
  | "about";

const SECTIONS: { id: SectionId; label: string; icon: IconName }[] = [
  { id: "appearance", label: "Appearance", icon: "sun" },
  { id: "editor", label: "Editor", icon: "file-code" },
  { id: "terminal", label: "Terminal", icon: "terminal" },
  { id: "ai", label: "AI providers", icon: "sparkles" },
  { id: "integrations", label: "Integrations", icon: "plug" },
  { id: "remote", label: "Remote workspaces", icon: "plug" },
  { id: "plugins", label: "Plugins", icon: "box" },
  { id: "keyboard", label: "Keyboard", icon: "keyboard" },
  { id: "security", label: "Security", icon: "shield" },
  { id: "about", label: "About", icon: "info" },
];

const ACCENTS: { id: AccentName; hue: number; label: string }[] = [
  { id: "indigo", hue: 231, label: "Indigo" },
  { id: "emerald", hue: 158, label: "Emerald" },
  { id: "amber", hue: 38, label: "Amber" },
  { id: "sky", hue: 199, label: "Sky" },
  { id: "rose", hue: 342, label: "Rose" },
];

function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="switch-row">
      <div className="switch-row__text">
        <span className="switch-row__title">{label}</span>
        {hint ? <span className="switch-row__hint">{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** Settings surface. Every change applies immediately and persists via Rust. */
/** Save or remove one provider's key. The key lives in the OS keychain and is
 * never handed back to the UI — only its presence is reported. */
function ProviderKey({ provider }: { provider: AiProviderConfig | null }) {
  const [stored, setStored] = useState<boolean | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const providerId = provider?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    setStored(null);
    setValue("");
    setNote(null);
    if (!providerId || !isDesktop) {
      setStored(false);
      return;
    }
    void hasProviderKey(providerId)
      .then((present) => {
        if (!cancelled) setStored(present);
      })
      .catch(() => {
        if (!cancelled) setStored(false);
      });
    return () => {
      cancelled = true;
    };
  }, [providerId]);

  if (!provider) return null;

  const save = async (): Promise<void> => {
    const key = value.trim();
    if (!key) return;
    setBusy(true);
    setNote(null);
    try {
      await saveProviderKey(provider.id, key);
      setStored(true);
      setValue("");
      setNote("Saved to the system keychain.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const forget = async (): Promise<void> => {
    setBusy(true);
    setNote(null);
    try {
      await clearProviderKey(provider.id);
      setStored(false);
      setNote("Key removed.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="field">
      <label className="field__label" htmlFor={`ai-key-${provider.id}`}>
        API key
      </label>
      <div className="row">
        <input
          id={`ai-key-${provider.id}`}
          className="input"
          type="password"
          value={value}
          placeholder={stored ? "Key saved — paste a new one to replace it" : "Paste the provider key"}
          onChange={(event) => setValue(event.target.value)}
          spellCheck={false}
          autoComplete="off"
          disabled={!isDesktop || busy}
        />
        <button
          className="btn btn--sm"
          onClick={() => void save()}
          disabled={!isDesktop || busy || value.trim().length === 0}
        >
          Save
        </button>
        {stored ? (
          <button className="btn btn--sm btn--ghost" onClick={() => void forget()} disabled={busy}>
            Remove
          </button>
        ) : null}
      </div>
      <span className="field__hint">
        {!isDesktop
          ? "Keys can only be stored from the desktop app."
          : stored === null
            ? "Checking the keychain…"
            : stored
              ? "Stored in the OS keychain. It never enters settings.json and is never sent back to the UI."
              : `No key saved for ${provider.label} yet.`}
        {note ? ` ${note}` : ""}
      </span>
    </div>
  );
}

/** Token field for an integration. Stored in the OS keychain under the service
 * id by the same credential commands the AI providers use. */
function TokenField({ id, name, hint }: { id: string; name: string; hint: string }) {
  const [stored, setStored] = useState<boolean | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStored(null);
    setValue("");
    setNote(null);
    if (!isDesktop) {
      setStored(false);
      return;
    }
    hasProviderKey(id)
      .then((present) => {
        if (!cancelled) setStored(present);
      })
      .catch(() => {
        if (!cancelled) setStored(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const save = async (): Promise<void> => {
    const token = value.trim();
    if (!token) return;
    setBusy(true);
    setNote(null);
    try {
      await saveProviderKey(id, token);
      setStored(true);
      setValue("");
      setNote("Saved to the system keychain.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const forget = async (): Promise<void> => {
    setBusy(true);
    setNote(null);
    try {
      await clearProviderKey(id);
      setStored(false);
      setNote("Token removed.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="field">
      <label className="field__label" htmlFor={`integration-token-${id}`}>
        {name} token
      </label>
      <div className="row">
        <input
          id={`integration-token-${id}`}
          className="input"
          type="password"
          value={value}
          placeholder={stored ? "Token saved — paste a new one to replace it" : `Paste the ${name} token`}
          onChange={(event) => setValue(event.target.value)}
          spellCheck={false}
          autoComplete="off"
          disabled={!isDesktop || busy}
        />
        <button
          className="btn btn--sm"
          onClick={() => void save()}
          disabled={!isDesktop || busy || value.trim().length === 0}
        >
          Save
        </button>
        {stored ? (
          <button className="btn btn--sm btn--ghost" onClick={() => void forget()} disabled={busy}>
            Remove
          </button>
        ) : null}
      </div>
      <span className="field__hint">
        {hint}
        {!isDesktop
          ? " Tokens can only be stored from the desktop app."
          : stored === null
            ? " Checking the keychain…"
            : stored
              ? " Stored in the OS keychain. It never enters settings.json and is never sent back to the UI."
              : ` No token saved for ${name} yet.`}
        {note ? ` ${note}` : ""}
      </span>
    </div>
  );
}

/** Local plugins: JSON manifests in the plugins folder. Each enabled plugin's
 * commands appear in the command palette and insert text into the editor. */
function PluginsSection() {
  const dir = usePluginStore((state) => state.dir);
  const plugins = usePluginStore((state) => state.plugins);
  const setEnabled = usePluginStore((state) => state.setEnabled);
  const [note, setNote] = useState<string | null>(null);

  const toggle = async (id: string, enabled: boolean): Promise<void> => {
    setNote(null);
    try {
      await setEnabled(id, enabled);
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    }

  };

  return (
    <>
      <h2 className="settings__section-title">Plugins</h2>
      <p className="settings__section-sub">
        Drop a manifest JSON file into the plugins folder below, then restart
        the app. A manifest declares commands that insert text into the active
        editor; plugins cannot run code.
      </p>
      <div className="settings__group">
        {dir ? (
          <Row label="Plugins folder" hint={dir}>
            <span className="chip mono">.json</span>
          </Row>
        ) : null}
        {plugins.length === 0 ? (
          <Row label="No plugins installed" hint="Add a manifest JSON file to the folder above.">
            <span className="chip">None</span>
          </Row>
        ) : (
          plugins.map((plugin) => (
            <Row
              key={plugin.id}
              label={`${plugin.name}${plugin.version ? ` ${plugin.version}` : ""}`}
              hint={`${plugin.description ? `${plugin.description} — ` : ""}${plugin.commands.length} command(s): ${plugin.commands.map((c) => c.title).join(", ")}`}
            >
              <Switch
                checked={plugin.enabled}
                onChange={(checked) => void toggle(plugin.id, checked)}
                label={`Enable ${plugin.name}`}
              />
            </Row>
          ))
        )}
      </div>
      {note ? <p className="field__hint">{note}</p> : null}
    </>
  );
}

function RemoteSection({
  profiles,
  onChange,
}: {
  profiles: RemoteProfile[];
  onChange: (profiles: RemoteProfile[]) => void;
}) {
  const openProject = useAppStore((state) => state.openProject);
  const closeProject = useAppStore((state) => state.closeProject);
  const [draft, setDraft] = useState<RemoteProfile>({
    id: "", name: "", host: "", user: "", port: 22, path: "",
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const save = () => {
    if (!draft.name.trim() || !draft.host.trim() || !draft.path.trim()) {
      setNote("Name, host, and remote path are required.");
      return;
    }
    const profile = {
      ...draft,
      id: draft.id || `remote-${Date.now().toString(36)}`,
      name: draft.name.trim(),
      host: draft.host.trim(),
      user: draft.user.trim(),
      path: draft.path.trim(),
      port: Math.max(1, Math.min(65535, draft.port || 22)),
    };
    onChange([...profiles.filter((item) => item.id !== profile.id), profile]);
    setDraft({ id: "", name: "", host: "", user: "", port: 22, path: "" });
    setNote("Remote workspace saved.");
  };

  const connect = async (profile: RemoteProfile) => {
    setBusy(true);
    setNote(null);
    try {
      const project = await connectRemote(profile);
      await openProject(project.path);
      setNote(`Connected to ${profile.name}.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setNote(null);
    try {
      await disconnectRemote();
      await closeProject();
      setNote("Remote workspace disconnected.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="settings__section-title">Remote workspaces</h2>
      <p className="settings__section-sub">
        Mount a project over SSH with sshfs. SSH agent keys and ~/.ssh/config are used by the
        system client; passwords and private keys are never stored here.
      </p>
      <div className="settings__group">
        {profiles.map((profile) => (
          <Row key={profile.id} label={profile.name} hint={`${profile.user ? `${profile.user}@` : ""}${profile.host}:${profile.port}${profile.path}`}>
            <div className="row">
              <button className="btn btn--sm" disabled={!isDesktop || busy} onClick={() => void connect(profile)}>Connect</button>
              <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => onChange(profiles.filter((item) => item.id !== profile.id))}>Remove</button>
            </div>
          </Row>
        ))}
      </div>
      <div className="settings__group">
        <div className="field">
          <label className="field__label" htmlFor="remote-name">Profile name</label>
          <input id="remote-name" className="input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Build server" />
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label className="field__label" htmlFor="remote-user">User</label>
            <input id="remote-user" className="input" value={draft.user} onChange={(event) => setDraft({ ...draft, user: event.target.value })} placeholder="ubuntu" />
          </div>
          <div className="field" style={{ width: 100 }}>
            <label className="field__label" htmlFor="remote-port">Port</label>
            <input id="remote-port" className="input" type="number" min={1} max={65535} value={draft.port} onChange={(event) => setDraft({ ...draft, port: Number(event.target.value) })} />
          </div>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="remote-host">Host</label>
          <input id="remote-host" className="input" value={draft.host} onChange={(event) => setDraft({ ...draft, host: event.target.value })} placeholder="dev.example.com" />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="remote-path">Remote project path</label>
          <input id="remote-path" className="input mono" value={draft.path} onChange={(event) => setDraft({ ...draft, path: event.target.value })} placeholder="/home/ubuntu/project" />
        </div>
        <div className="row">
          <button className="btn btn--sm btn--primary" disabled={!isDesktop || busy} onClick={save}>Save workspace</button>
          <button className="btn btn--sm btn--ghost" disabled={!isDesktop || busy} onClick={() => void disconnect()}>Disconnect</button>
        </div>
        {note ? <span className="field__hint">{note}</span> : null}
      </div>
    </>
  );
}

/** Add, reorder, enable and remove provider records. Keys are handled separately. */
function ProviderManager({
  providers,
  activeId,
  onChange,
}: {
  providers: AiProviderConfig[];
  activeId: string;
  onChange: (providers: AiProviderConfig[], nextActive?: string) => void;
}) {
  const [presetId, setPresetId] = useState(PROVIDER_PRESETS[0].id);
  const available = PROVIDER_PRESETS.filter(
    (preset) => !providers.some((provider) => provider.id === preset.id),
  );
  const selected = available.find((preset) => preset.id === presetId) ?? available[0] ?? null;

  const add = () => {
    if (!selected || providers.length >= MAX_PROVIDERS) return;
    const id = uniqueProviderId(providers, selected.label);
    onChange([...providers, providerFromPreset(selected, id)], id);
  };

  const remove = (id: string) => {
    if (providers.length <= 1) return;
    const remaining = providers.filter((provider) => provider.id !== id);
    onChange(remaining, id === activeId ? (remaining[0]?.id ?? undefined) : undefined);
  };

  return (
    <div className="provider-list">
      {providers.map((provider, index) => (
        <div
          key={provider.id}
          className={`provider-row ${provider.id === activeId ? "provider-row--active" : ""}`.trim()}
        >
          <button
            className="provider-row__name"
            onClick={() => onChange(providers, provider.id)}
            title="Use this provider for new requests"
          >
            <span className="truncate">{provider.label}</span>
            <span className="provider-row__id truncate mono">{provider.model}</span>
          </button>
          <Switch
            label={`Enable ${provider.label}`}
            checked={provider.enabled}
            onChange={(value) =>
              onChange(
                providers.map((item) =>
                  item.id === provider.id ? { ...item, enabled: value } : item,
                ),
              )
            }
          />
          <button
            className="icon-button"
            onClick={() => onChange(moveProvider(providers, provider.id, -1))}
            disabled={index === 0}
            aria-label={`Move ${provider.label} up`}
            title="Move up"
          >
            <Icon name="chevron-right" size={13} style={{ transform: "rotate(-90deg)" }} />
          </button>
          <button
            className="icon-button"
            onClick={() => onChange(moveProvider(providers, provider.id, 1))}
            disabled={index === providers.length - 1}
            aria-label={`Move ${provider.label} down`}
            title="Move down"
          >
            <Icon name="chevron-right" size={13} style={{ transform: "rotate(90deg)" }} />
          </button>
          <button
            className="icon-button"
            onClick={() => remove(provider.id)}
            disabled={providers.length <= 1}
            aria-label={`Remove ${provider.label}`}
            title="Remove provider"
          >
            <Icon name="trash" size={13} />
          </button>
        </div>
      ))}

      <div className="provider-add">
        <select
          className="select"
          aria-label="Provider preset to add"
          value={selected?.id ?? ""}
          onChange={(event) => setPresetId(event.target.value)}
          disabled={available.length === 0 || providers.length >= MAX_PROVIDERS}
        >
          {available.length === 0 ? <option value="">Every preset is already added</option> : null}
          {available.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
        <button
          className="btn btn--sm"
          onClick={add}
          disabled={!selected || providers.length >= MAX_PROVIDERS}
        >
          Add provider
        </button>
      </div>
    </div>
  );
}

export function SettingsDialog() {
  const open = useAppStore((state) => state.settingsOpen);
  const setOpen = useAppStore((state) => state.setSettingsOpen);
  const settings = useAppStore((state) => state.settings);
  const update = useAppStore((state) => state.updateSettings);
  const info = useAppStore((state) => state.info);
  const runtime = useAppStore((state) => state.runtime);
  const project = useAppStore((state) => state.project);

  const [section, setSection] = useState<SectionId>("appearance");
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateNote, setUpdateNote] = useState<string | null>(null);

  const runUpdate = async () => {
    setUpdateBusy(true);
    setUpdateNote(null);
    try {
      const result = await updateApp(settings.ghosttyMirrorUrl);
      setUpdateNote(
        result.output.trim() ? `${result.message}\n\n${result.output.trim()}` : result.message,
      );
    } catch (error) {
      setUpdateNote(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdateBusy(false);
    }
  };

  if (!open) return null;

  const setEditor = (patch: Partial<EditorSettings>) =>
    update((current: Settings) => ({ ...current, editor: { ...current.editor, ...patch } }));
  const setTerminal = (patch: Partial<TerminalSettings>) =>
    update((current: Settings) => ({
      ...current,
      terminal: { ...current.terminal, ...patch },
    }));
  const setAi = (patch: Partial<AiSettings>) =>
    update((current: Settings) => ({ ...current, ai: { ...current.ai, ...patch } }));

  const renderSection = () => {
    switch (section) {
      case "appearance":
        return (
          <>
            <h2 className="settings__section-title">Appearance</h2>
            <p className="settings__section-sub">
              Themes and accents apply instantly and persist between launches.
            </p>
            <div className="settings__group">
              <Row label="Theme" hint="Dark is tuned for long sessions; light for daylight.">
                <div className="row">
                  <button
                    className={`btn btn--sm ${settings.theme === "dark" ? "btn--primary" : ""}`.trim()}
                    onClick={() => update((current) => ({ ...current, theme: "dark" }))}
                  >
                    <Icon name="moon" size={13} />
                    Dark
                  </button>
                  <button
                    className={`btn btn--sm ${settings.theme === "light" ? "btn--primary" : ""}`.trim()}
                    onClick={() => update((current) => ({ ...current, theme: "light" }))}
                  >
                    <Icon name="sun" size={13} />
                    Light
                  </button>
                </div>
              </Row>
              <Row label="Accent" hint="Used for selection, focus rings and active states.">
                <div className="settings__swatches">
                  {ACCENTS.map((accent) => (
                    <button
                      key={accent.id}
                      aria-label={accent.label}
                      title={accent.label}
                      className={`swatch ${settings.accent === accent.id ? "swatch--active" : ""}`.trim()}
                      style={{ background: `hsl(${accent.hue} 78% 58%)` }}
                      onClick={() =>
                        update((current) => ({ ...current, accent: accent.id }))
                      }
                    />
                  ))}
                </div>
              </Row>
            </div>
          </>
        );

      case "editor":
        return (
          <>
            <h2 className="settings__section-title">Editor</h2>
            <p className="settings__section-sub">
              Applies to every open editor immediately.
            </p>
            <div className="settings__group">
              <Row label="Font size" hint="Code font size in pixels.">
                <input
                  className="input"
                  type="number"
                  min={10}
                  max={22}
                  step={1}
                  style={{ width: 84 }}
                  value={settings.editor.fontSize}
                  onChange={(event) =>
                    setEditor({
                      fontSize: Math.min(22, Math.max(10, Number(event.target.value) || 13)),
                    })
                  }
                />
              </Row>
              <Row label="Tab size" hint="Spaces inserted by the tab key.">
                <select
                  className="select"
                  style={{ width: 84 }}
                  value={settings.editor.tabSize}
                  onChange={(event) => setEditor({ tabSize: Number(event.target.value) })}
                >
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                  <option value={8}>8</option>
                </select>
              </Row>
              <Row label="Word wrap" hint="Wrap long lines instead of scrolling sideways.">
                <Switch
                  label="Word wrap"
                  checked={settings.editor.wordWrap}
                  onChange={(value) => setEditor({ wordWrap: value })}
                />
              </Row>
              <Row label="Autosave" hint="Write the file 800 ms after typing stops.">
                <Switch
                  label="Autosave"
                  checked={settings.editor.autosave}
                  onChange={(value) => setEditor({ autosave: value })}
                />
              </Row>
            </div>
            <h3 className="settings__subhead">IntelliSense & navigation</h3>
            <div className="settings__group">
              <Row
                label="Vim keybindings"
                hint="Modal editing in the editor. Escape returns to normal mode."
              >
                <Switch
                  label="Vim keybindings"
                  checked={settings.editor.vimMode}
                  onChange={(value) => setEditor({ vimMode: value })}
                />
              </Row>
              <Row label="Minimap" hint="Overview strip with click-to-jump.">
                <Switch
                  label="Minimap"
                  checked={settings.editor.minimap}
                  onChange={(value) => setEditor({ minimap: value })}
                />
              </Row>
              <Row
                label="Outline panel"
                hint="Show the symbol outline tab in the sidebar."
              >
                <Switch
                  label="Outline panel"
                  checked={settings.editor.showOutline}
                  onChange={(value) => setEditor({ showOutline: value })}
                />
              </Row>
              <Row
                label="Format on save"
                hint="Run the project formatter (prettier, rustfmt, black, gofmt, shfmt) before writing."
              >
                <Switch
                  label="Format on save"
                  checked={settings.editor.formatOnSave}
                  onChange={(value) => setEditor({ formatOnSave: value })}
                />
              </Row>
            </div>
            <p className="settings__note">
              Diagnostics come from the project's configured typecheck/lint
              command. Hover definitions and symbol highlights are indexed
              across project files; completion remains document-local because
              there is no language server.
            </p>
          </>
        );

      case "terminal":
        return (
          <>
            <h2 className="settings__section-title">Terminal</h2>
            <p className="settings__section-sub">
              Commands run without a shell through a strict allowlist, so pipes,
              redirection and substitution are refused.
            </p>
            <div className="settings__group">
              <Row label="Font size" hint="Terminal output size in pixels.">
                <input
                  className="input"
                  type="number"
                  min={10}
                  max={20}
                  style={{ width: 84 }}
                  value={settings.terminal.fontSize}
                  onChange={(event) =>
                    setTerminal({
                      fontSize: Math.min(20, Math.max(10, Number(event.target.value) || 12)),
                    })
                  }
                />
              </Row>
              <Row label="Shell" hint="Used to execute terminal commands.">
                <input
                  type="text"
                  className="select"
                  style={{ width: 180 }}
                  value={settings.terminal.shell}
                  onChange={(event) => setTerminal({ shell: event.target.value })}
                  placeholder="Shell executable or path"
                />
              </Row>
            </div>
            <p className="settings__note">
              Commands run through the selected shell with your normal environment.
              Shell commands can modify the system, project, or files outside the project.
            </p>
          </>
        );

      case "ai": {
        const active =
          settings.ai.providers.find((item) => item.id === settings.ai.activeProvider) ??
          settings.ai.providers[0] ??
          null;
        // Model and endpoint belong to the provider record, not to global settings.
        const setProvider = (patch: Partial<AiProviderConfig>) =>
          setAi({
            providers: settings.ai.providers.map((item) =>
              item.id === active?.id ? { ...item, ...patch } : item,
            ),
          });
        return (
          <>
            <h2 className="settings__section-title">AI providers</h2>
            <p className="settings__section-sub">
              Add, reorder and enable endpoints. Keys live in the OS keychain; models,
              prices and sampling are stored per provider.
            </p>
            <div className="settings__group">
              <div className="settings__group-title">Behavior</div>
              <Row
                label="Enable AI assistant"
                hint="When off, the workspace refuses to send and says why."
              >
                <Switch
                  label="Enable AI assistant"
                  checked={settings.ai.enabled}
                  onChange={(value) => setAi({ enabled: value })}
                />
              </Row>
              <Row
                label="Allow file edits"
                hint="The assistant proposes whole files; you review the diff and apply each one."
              >
                <Switch
                  label="Allow file edits"
                  checked={settings.ai.allowEdits !== false}
                  onChange={(value) => setAi({ allowEdits: value })}
                />
              </Row>
              <Row
                label="Provider enabled"
                hint="Disabled providers are skipped when picking a default."
              >
                <Switch
                  label={`Enable ${active?.label ?? "provider"}`}
                  checked={active?.enabled ?? false}
                  onChange={(value) => setProvider({ enabled: value })}
                />
              </Row>
            </div>
            <h3 className="settings__subhead">Agent</h3>
            <div className="settings__group">
              <Row
                label="Agent commands"
                hint="Let the agent run tests and builds in the terminal. Destructive commands still ask first."
              >
                <Switch
                  label="Agent commands"
                  checked={settings.ai.agent.allowCommands}
                  onChange={(value) =>
                    setAi({ agent: { ...settings.ai.agent, allowCommands: value } })
                  }
                />
              </Row>
              <Row
                label="Agent step limit"
                hint="How many model turns one agent run may take before it stops."
              >
                <input
                  className="input"
                  style={{ width: 80 }}
                  type="number"
                  min={1}
                  max={40}
                  value={settings.ai.agent.maxSteps}
                  onChange={(event) =>
                    setAi({
                      agent: {
                        ...settings.ai.agent,
                        maxSteps: Math.max(1, Math.min(40, Number(event.target.value) || 1)),
                      },
                    })
                  }
                />
              </Row>
            </div>
            <h3 className="settings__subhead">Providers</h3>
            <ProviderManager
              providers={settings.ai.providers}
              activeId={active?.id ?? ""}
              onChange={(providers, nextActive) =>
                setAi({
                  providers,
                  ...(nextActive ? { activeProvider: nextActive } : {}),
                })
              }
            />
            <div className="settings__card">
              <div className="settings__group-title">Selected provider</div>
              <div className="field">
                <label className="field__label" htmlFor="ai-label">
                  Name
                </label>
                <input
                  id="ai-label"
                  className="input"
                  value={active?.label ?? ""}
                  onChange={(event) => setProvider({ label: event.target.value })}
                  disabled={!active}
                />
              </div>
              <div className="field">
                <label className="field__label" htmlFor="ai-model">
                  Model
                </label>
                <input
                  id="ai-model"
                  className="input"
                  value={active?.model ?? ""}
                  placeholder="gpt-4o-mini"
                  onChange={(event) => setProvider({ model: event.target.value })}
                  spellCheck={false}
                  disabled={!active}
                />
                <span className="field__hint">
                  Model identifier used by the provider. The Model dropdown in the chat panel
                  decides which enabled provider answers.
                </span>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="ai-base-url">
                  Base URL
                </label>
                <input
                  id="ai-base-url"
                  className="input"
                  value={active?.baseUrl ?? ""}
                  placeholder="https://api.openai.com/v1"
                  onChange={(event) => setProvider({ baseUrl: event.target.value })}
                  spellCheck={false}
                  disabled={!active}
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label className="field__label" htmlFor="ai-temperature">
                    Temperature
                  </label>
                  <input
                    id="ai-temperature"
                    className="input"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={active?.temperature ?? 0.2}
                    onChange={(event) =>
                      setProvider({
                        temperature: Math.min(2, Math.max(0, Number(event.target.value) || 0)),
                      })
                    }
                    disabled={!active}
                  />
                  <span className="field__hint">0 is focused, 2 is exploratory.</span>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="ai-max-tokens">
                    Max output tokens
                  </label>
                  <input
                    id="ai-max-tokens"
                    className="input"
                    type="number"
                    min={64}
                    max={32000}
                    step={64}
                    value={active?.maxTokens ?? 2048}
                    onChange={(event) =>
                      setProvider({
                        maxTokens: Math.min(
                          32_000,
                          Math.max(64, Math.round(Number(event.target.value) || 2048)),
                        ),
                      })
                    }
                    disabled={!active}
                  />
                  <span className="field__hint">Completion cap for one reply.</span>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="ai-context-window">
                    Context window
                  </label>
                  <input
                    id="ai-context-window"
                    className="input"
                    type="number"
                    min={1000}
                    max={2000000}
                    step={1000}
                    value={active?.contextWindow ?? 32000}
                    onChange={(event) =>
                      setProvider({
                        contextWindow: Math.min(
                          2_000_000,
                          Math.max(1_000, Math.round(Number(event.target.value) || 32_000)),
                        ),
                      })
                    }
                    disabled={!active}
                  />
                  <span className="field__hint">Used to warn about oversized context.</span>
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="ai-input-price">
                    USD per 1M tokens
                  </label>
                  <div className="field-grid">
                    <div className="field">
                      <label className="field__label" htmlFor="ai-input-price">Input</label>
                      <input
                        id="ai-input-price"
                        className="input"
                        type="number"
                        min={0}
                        step={0.01}
                        value={active?.inputPrice ?? 0}
                        onChange={(event) =>
                          setProvider({ inputPrice: Math.max(0, Number(event.target.value) || 0) })
                        }
                        disabled={!active}
                      />
                    </div>
                    <div className="field">
                      <label className="field__label" htmlFor="ai-output-price">Output</label>
                      <input
                        id="ai-output-price"
                        className="input"
                        type="number"
                        min={0}
                        step={0.01}
                        value={active?.outputPrice ?? 0}
                        onChange={(event) =>
                          setProvider({ outputPrice: Math.max(0, Number(event.target.value) || 0) })
                        }
                        disabled={!active}
                      />
                    </div>
                  </div>
                </div>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="ai-system">
                  System prompt
                </label>
                <textarea
                  id="ai-system"
                  className="input"
                  value={settings.ai.systemPrompt}
                  placeholder="Extra instructions prepended to every conversation"
                  onChange={(event) => setAi({ systemPrompt: event.target.value })}
                  spellCheck={false}
                />
                <span className="field__hint">
                  Appended to the built-in assistant prompt; attached context follows it.
                </span>
              </div>
              <ProviderKey provider={active} />
            </div>
          </>
        );
      }

      case "integrations":
        return (
          <>
            <h2 className="settings__section-title">Integrations</h2>
            <p className="settings__section-sub">
              Connect Figma, Linear, Jira, Notion and Slack. Tokens go to the OS
              keychain; the Integrations panel in the bottom drawer shows live
              data from each connected service.
            </p>
            <div className="settings__group">
              {INTEGRATION_SERVICES.map((service) => (
                <TokenField
                  key={service.kind}
                  id={service.kind}
                  name={service.label}
                  hint={service.hint}
                />
              ))}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="jira-base-url">
                Jira instance URL
              </label>
              <input
                id="jira-base-url"
                className="input"
                value={settings.integrations.jiraBaseUrl}
                placeholder="https://your-domain.atlassian.net"
                onChange={(event) =>
                  update((current) => ({
                    ...current,
                    integrations: { jiraBaseUrl: event.target.value },
                  }))
                }
                spellCheck={false}
                autoComplete="off"
              />
              <span className="field__hint">
                The https host of your Jira cloud site. Required for the Jira token above to work.
              </span>
            </div>
          </>
        );

      case "remote":
        return (
          <RemoteSection
            profiles={settings.remoteProfiles}
            onChange={(remoteProfiles) =>
              update((current) => ({ ...current, remoteProfiles }))
            }
          />
        );

      case "plugins":
        return <PluginsSection />;

      case "keyboard":
        return (
          <>
            <h2 className="settings__section-title">Keyboard shortcuts</h2>
            <p className="settings__section-sub">
              Global accelerators. CodeMirror handles its own editing keys inside the
              editor.
            </p>
            <div className="settings__group">
              {COMMANDS.filter((command) => command.shortcut)
                .sort((a, b) => a.category.localeCompare(b.category))
                .map((command) => (
                  <div className="settings__shortcut-row" key={command.id}>
                    <span>{command.title}</span>
                    <kbd>{formatShortcut(command.shortcut)}</kbd>
                  </div>
                ))}
            </div>
          </>
        );

      case "security":
        return (
          <>
            <h2 className="settings__section-title">Security</h2>
            <p className="settings__section-sub">
              The app can only touch the folder you open.
            </p>
            <div className="settings__group">
              <Row
                label="Confirm destructive actions"
                hint="Ask before deleting files or discarding unsaved changes."
              >
                <Switch
                  label="Confirm destructive actions"
                  checked={settings.confirmDestructive}
                  onChange={(value) =>
                    update((current) => ({ ...current, confirmDestructive: value }))
                  }
                />
              </Row>
              <div className="settings__row">
                <div>
                  <div className="settings__row-label">IDE file sandbox</div>
                  <div className="settings__row-hint">
                    Every read and write is canonicalised and checked against this root.
                  </div>
                </div>
                <div className="settings__row-control">
                  <span className="chip mono" title={project?.path ?? "No project"}>
                    {project ? project.name : "No project"}
                  </span>
                </div>
              </div>
              <div className="settings__row">
                <div className="settings__row-label">Command execution</div>
                <div className="settings__row-control">
                  <span className="chip chip--success">Native shell</span>
                </div>
              </div>
              <div className="settings__row">
                <div className="settings__row-label">Shell syntax</div>
                <div className="settings__row-control">
                  <span className="chip chip--success">Supported</span>
                </div>
              </div>
              <div className="settings__row">
                <div className="settings__row-label">Network access</div>
                <div className="settings__row-control">
                  <span className="chip">Only endpoints you configure</span>
                </div>
              </div>
            </div>
            <p className="settings__note">
              The terminal runs commands through any configured shell, with standard input,
              Git prompts, unlimited runtime, and unlimited output. A project is optional.
            </p>
          </>
        );

      case "about":
        return (
          <>
            <h2 className="settings__section-title">About</h2>
            <p className="settings__section-sub">
              A local-first desktop workspace for developers.
            </p>
            <div className="settings__group">
              <div className="settings__row">
                <div className="settings__row-label">Application</div>
                <div className="settings__row-control">
                  <span className="chip">{info?.name ?? "Developer Central"}</span>
                </div>
              </div>
              <div className="settings__row">
                <div className="settings__row-label">Version</div>
                <div className="settings__row-control">
                  <span className="chip mono">{info?.version ?? "1.1.001"}</span>
                </div>
              </div>
              <div className="settings__row">
                <div className="settings__row-label">Runtime</div>
                <div className="settings__row-control">
                  <span className="chip">
                    {runtime === "desktop"
                      ? `${info?.runtime ?? "Tauri"} · ${info?.tauriVersion ?? ""}`
                      : "Browser preview"}
                  </span>
                </div>
              </div>
              <div className="settings__row">
                <div className="settings__row-label">Platform</div>
                <div className="settings__row-control">
                  <span className="chip mono">
                    {info ? `${info.os}/${info.arch}` : "—"}
                  </span>
                </div>
              </div>
              <div className="settings__row">
                <div>
                  <div className="settings__row-label">Application updates</div>
                  <div className="settings__row-hint">
                    Check GitHub directly over the web, rebuild locally, then automatically replace
                    and restart the app.
                  </div>
                </div>
                <div className="settings__row-control">
                  <button
                    className="btn btn--sm btn--primary"
                    onClick={() => void runUpdate()}
                    disabled={!isDesktop || updateBusy}
                  >
                    {updateBusy ? "Updating…" : "Update app"}
                  </button>
                </div>
              </div>
              <div className="field">
                <label className="field__label" htmlFor="ghostty-mirror-url">
                  Ghostty release mirror URL
                </label>
                <input
                  id="ghostty-mirror-url"
                  className="input"
                  type="url"
                  value={settings.ghosttyMirrorUrl}
                  placeholder="https://mirror.example/libghostty-vt/1.0.1"
                  onChange={(event) =>
                    update((current) => ({
                      ...current,
                      ghosttyMirrorUrl: event.target.value,
                    }))
                  }
                  spellCheck={false}
                  autoComplete="url"
                />
                <span className="field__hint">
                  Optional trusted mirror base for the pinned Ghostty release files. Leave blank
                  to use upstream. Downloads are SHA-256 verified.
                </span>
              </div>
            </div>
            {updateNote ? <pre className="settings__note">{updateNote}</pre> : null}
            <p className="settings__note">
              Updates use GitHub directly and a managed local checkout to build with your installed
              Git, npm and Tauri toolchain. On macOS, the running app is replaced and restarted
              automatically.
            </p>
          </>
        );

      default:
        return null;
    }
  };

  return (
    <Modal
      title="Settings"
      subtitle="Preferences are stored locally and applied immediately."
      onClose={() => setOpen(false)}
      wide
      bodyFlush
    >
      <div className="settings">
        <nav className="settings__nav" aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              className={`settings__nav-item ${section === item.id ? "settings__nav-item--active" : ""}`.trim()}
              onClick={() => setSection(item.id)}
            >
              <Icon name={item.icon} size={14} />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="settings__content">{renderSection()}</div>
      </div>
    </Modal>
  );
}
