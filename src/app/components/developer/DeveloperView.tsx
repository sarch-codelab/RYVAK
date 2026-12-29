import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Code2,
  Copy,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  TriangleAlert,
  Webhook,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import {
  MAX_COMMANDS_PER_BOT,
  MAX_WEBHOOKS_PER_BOT,
  WEBHOOK_EVENTS,
  createBotApp,
  createBotCommand,
  createBotWebhook,
  deleteBotCommand,
  deleteBotWebhook,
  getBotTokenInfo,
  installBotOnSpace,
  listAdminSpaces,
  listBotApps,
  listBotAudit,
  listBotCommands,
  listBotWebhooks,
  permissionLabel,
  regenerateBotToken,
  renameBot,
  setBotEnabled,
  uninstallBotFromSpace,
  updateBotApp,
  webhookEventLabel,
  type AdminSpace,
  type BotApp,
  type BotAuditEntry,
  type BotCommand,
  type BotWebhook,
  type CreatedBot,
} from '../../lib/developer';

const dateFormatter = new Intl.DateTimeFormat('es', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

const dateTimeFormatter = new Intl.DateTimeFormat('es', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}

function serverCountLabel(count: number): string {
  return count === 1 ? '1 servidor' : `${count} servidores`;
}

function CopyButton({
  value,
  field,
  label,
  copied,
  onCopy,
}: {
  value: string;
  field: string;
  label: string;
  copied: string | null;
  onCopy: (value: string, field: string) => void;
}) {
  const active = copied === field;
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => onCopy(value, field)}
      className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold transition-colors flex-shrink-0 ${
        active
          ? 'bg-[#A3F51E]/15 text-[#A3F51E]'
          : 'bg-(--app-bg-3) text-(--app-text)/70 hover:text-(--app-text)'
      }`}
    >
      {active ? (
        <Check className="w-3.5 h-3.5" aria-hidden />
      ) : (
        <Copy className="w-3.5 h-3.5" aria-hidden />
      )}
      {active ? 'Copiado' : 'Copiar'}
    </button>
  );
}

/**
 * Panel de RYVAK Developer (Fase 1).
 *
 * Lista las apps del usuario, crea app + bot, muestra el token una sola vez y
 * permite invitar el bot a un servidor donde sea dueño o administrador.
 */
export function DeveloperView() {
  const [apps, setApps] = useState<BotApp[]>([]);
  const [spaces, setSpaces] = useState<AdminSpace[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [tab, setTab] = useState<'general' | 'bot' | 'commands' | 'events'>('general');

  const [createOpen, setCreateOpen] = useState(false);
  const [appName, setAppName] = useState('');
  const [botName, setBotName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBotName, setEditBotName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [invitePerms, setInvitePerms] = useState<string[]>([]);
  const [botBusy, setBotBusy] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [botNotice, setBotNotice] = useState<string | null>(null);
  const [removingSpaceId, setRemovingSpaceId] = useState<string | null>(null);
  const [tokenInfo, setTokenInfo] = useState<{ prefix: string | null; createdAt: string | null } | null>(
    null,
  );

  const [freshToken, setFreshToken] = useState<CreatedBot | null>(null);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);

  const [spaceChoice, setSpaceChoice] = useState('');
  const [installing, setInstalling] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteOk, setInviteOk] = useState<string | null>(null);

  const [webhooks, setWebhooks] = useState<BotWebhook[]>([]);
  const [audit, setAudit] = useState<BotAuditEntry[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [eventsTick, setEventsTick] = useState(0);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvents, setWebhookEvents] = useState<string[]>(['message.created']);
  const [creatingWebhook, setCreatingWebhook] = useState(false);
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [webhookNotice, setWebhookNotice] = useState<string | null>(null);
  const [deletingWebhookId, setDeletingWebhookId] = useState<string | null>(null);

  const [commands, setCommands] = useState<BotCommand[]>([]);
  const [commandsLoading, setCommandsLoading] = useState(false);
  const [commandsError, setCommandsError] = useState<string | null>(null);
  const [commandsTick, setCommandsTick] = useState(0);
  const [commandName, setCommandName] = useState('');
  const [commandDescription, setCommandDescription] = useState('');
  const [creatingCommand, setCreatingCommand] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [deletingCommandId, setDeletingCommandId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [appsResult, spacesResult] = await Promise.all([listBotApps(), listAdminSpaces()]);
    if (appsResult.ok) {
      setApps(appsResult.data);
      setSelectedAppId((prev) =>
        prev && appsResult.data.some((app) => app.id === prev)
          ? prev
          : (appsResult.data[0]?.id ?? null),
      );
    } else {
      setLoadError(appsResult.error);
    }
    if (spacesResult.ok) {
      setSpaces(spacesResult.data);
    } else if (appsResult.ok) {
      setLoadError(spacesResult.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const selected = useMemo(
    () => apps.find((app) => app.id === selectedAppId) ?? null,
    [apps, selectedAppId],
  );

  const availableSpaces = useMemo(() => {
    const installed = new Set(selected?.installations.map((inst) => inst.spaceId) ?? []);
    return spaces.filter((space) => !installed.has(space.id));
  }, [spaces, selected]);

  // Al cambiar de app se limpian los avisos de invitación.
  useEffect(() => {
    setInviteError(null);
    setInviteOk(null);
  }, [selectedAppId]);

  // Los permisos para invitar parten de los que trae el bot. Solo se
  // reinician si cambia el bot, no cuando la lista se refresca.
  const selectedBotId = selected?.bot?.id ?? null;
  const selectedBotPermsKey = (selected?.bot?.permissions ?? []).join(',');
  useEffect(() => {
    setInvitePerms(selectedBotPermsKey ? selectedBotPermsKey.split(',') : []);
  }, [selectedBotId, selectedBotPermsKey]);

  // Prefijo del token activo: no se guarda la clave, solo los primeros caracteres.
  useEffect(() => {
    setTokenInfo(null);
    setBotError(null);
    setBotNotice(null);
    if (!selectedBotId) return;
    let cancelled = false;
    void getBotTokenInfo(selectedBotId).then((result) => {
      if (!cancelled && result.ok) setTokenInfo(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedBotId]);

  // Los avisos de comandos y webhooks no se mezclan entre apps.
  useEffect(() => {
    setWebhookError(null);
    setWebhookNotice(null);
    setCommandError(null);
    setCommandNotice(null);
  }, [selectedAppId]);

  // Los comandos se cargan al abrir la pestaña Comandos.
  useEffect(() => {
    if (tab !== 'commands' || !selectedBotId) return;
    let cancelled = false;
    setCommandsLoading(true);
    setCommandsError(null);
    void listBotCommands(selectedBotId).then((result) => {
      if (cancelled) return;
      if (result.ok) setCommands(result.data);
      else setCommandsError(result.error);
      setCommandsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [tab, selectedBotId, commandsTick]);

  // Webhooks y actividad se cargan al abrir la pestaña Eventos.
  useEffect(() => {
    if (tab !== 'events' || !selectedBotId) return;
    let cancelled = false;
    setEventsLoading(true);
    setEventsError(null);
    void Promise.all([listBotWebhooks(selectedBotId), listBotAudit(selectedBotId)]).then(
      ([hooksResult, auditResult]) => {
        if (cancelled) return;
        if (hooksResult.ok) setWebhooks(hooksResult.data);
        if (auditResult.ok) setAudit(auditResult.data);
        if (!hooksResult.ok) setEventsError(hooksResult.error);
        else if (!auditResult.ok) setEventsError(auditResult.error);
        setEventsLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [tab, selectedBotId, eventsTick]);

  // El selector siempre apunta a un servidor donde el bot aún no está.
  useEffect(() => {
    setSpaceChoice((prev) =>
      availableSpaces.some((space) => space.id === prev) ? prev : (availableSpaces[0]?.id ?? ''),
    );
  }, [availableSpaces]);

  const copyValue = (value: string, field: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopied(field);
        if (copyTimer.current) window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopied(null), 1800);
      })
      .catch(() => undefined);
  };

  const openCreate = () => {
    setAppName('');
    setBotName('');
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = appName.trim();
    if (!name) {
      setCreateError('Escribe un nombre para la aplicación');
      return;
    }
    setCreating(true);
    setCreateError(null);
    const result = await createBotApp({ name, botName: botName.trim() || undefined });
    setCreating(false);
    if (!result.ok) {
      setCreateError(result.error);
      return;
    }

    const created = result.data;
    setFreshToken(created);
    setCreateOpen(false);
    setTab('bot');

    const reloaded = await listBotApps();
    if (reloaded.ok) {
      setApps(reloaded.data);
    } else {
      // Si la lista no se pudo refrescar, la app recién creada se muestra igual
      // para que el token no se pierda en pantalla.
      const botLabel = botName.trim() || name;
      const optimistic: BotApp = {
        id: created.appId,
        name,
        description: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        bot: {
          id: created.botId,
          appId: created.appId,
          userId: created.userId,
          name: botLabel,
          permissions: ['read_messages', 'send_messages'],
          enabled: true,
          lastUsedAt: null,
        },
        installations: [],
      };
      setApps((prev) => [optimistic, ...prev.filter((app) => app.id !== optimistic.id)]);
      setLoadError(reloaded.error);
    }
    setSelectedAppId(created.appId);
  };

  const openEdit = () => {
    if (!selected) return;
    setEditName(selected.name);
    setEditBotName(selected.bot?.name ?? '');
    setEditDescription(selected.description ?? '');
    setEditError(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    const bot = selected.bot;
    const nextBotName = editBotName.trim();
    if (bot && !nextBotName) {
      setEditError('Escribe un nombre para el bot');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    const result = await updateBotApp(selected.id, {
      name: editName,
      description: editDescription,
    });
    if (!result.ok) {
      setSavingEdit(false);
      setEditError(result.error);
      return;
    }
    let savedBotName = bot?.name ?? '';
    if (bot && nextBotName !== bot.name) {
      const renamed = await renameBot(bot.id, nextBotName);
      if (!renamed.ok) {
        setSavingEdit(false);
        setEditError(renamed.error);
        return;
      }
      savedBotName = renamed.data.name;
    }
    setSavingEdit(false);
    const saved = result.data;
    setApps((prev) =>
      prev.map((app) =>
        app.id === selected.id
          ? {
              ...app,
              name: saved.name,
              description: saved.description,
              updatedAt: new Date().toISOString(),
              bot: app.bot ? { ...app.bot, name: savedBotName } : app.bot,
            }
          : app,
      ),
    );
    setEditOpen(false);
  };

  const handleToggleBot = async () => {
    const bot = selected?.bot;
    if (!bot) return;
    setBotBusy(true);
    setBotError(null);
    setBotNotice(null);
    const result = await setBotEnabled(bot.id, !bot.enabled);
    setBotBusy(false);
    if (!result.ok) {
      setBotError(result.error);
      return;
    }
    const enabled = result.data.enabled;
    setApps((prev) =>
      prev.map((app) =>
        app.id === selected?.id && app.bot
          ? { ...app, bot: { ...app.bot, enabled } }
          : app,
      ),
    );
    setBotNotice(enabled ? 'Bot activado.' : 'Bot desactivado. No podrá usar la API.');
  };

  const handleRemoveInstallation = async (spaceId: string, spaceName: string) => {
    const bot = selected?.bot;
    if (!bot) return;
    if (!window.confirm(`¿Quitar ${bot.name} de ${spaceName}?`)) return;
    setRemovingSpaceId(spaceId);
    setInviteError(null);
    setInviteOk(null);
    const result = await uninstallBotFromSpace(bot.id, spaceId);
    setRemovingSpaceId(null);
    if (!result.ok) {
      setInviteError(result.error);
      return;
    }
    setInviteOk(`Bot quitado de ${spaceName}.`);
    const reloaded = await listBotApps();
    if (reloaded.ok) {
      setApps(reloaded.data);
    } else {
      setInviteError(`El bot se quitó, pero no se pudo refrescar la lista: ${reloaded.error}`);
    }
  };

  const handleInstall = async () => {
    const bot = selected?.bot;
    if (!bot || !spaceChoice) return;
    if (invitePerms.length === 0) {
      setInviteError('Marca al menos un permiso para el bot');
      setInviteOk(null);
      return;
    }
    setInstalling(true);
    setInviteError(null);
    setInviteOk(null);
    const spaceName = spaces.find((space) => space.id === spaceChoice)?.name ?? 'el servidor';
    const orderedPerms = bot.permissions.filter((permission) => invitePerms.includes(permission));
    const result = await installBotOnSpace(bot.id, spaceChoice, orderedPerms);
    setInstalling(false);
    if (!result.ok) {
      setInviteError(result.error);
      return;
    }
    setInviteOk(`Bot añadido a ${spaceName}.`);
    const reloaded = await listBotApps();
    if (reloaded.ok) {
      setApps(reloaded.data);
    } else {
      setInviteError(`El bot se añadió, pero no se pudo refrescar la lista: ${reloaded.error}`);
    }
  };

  const handleRegenerate = async () => {
    const bot = selected?.bot;
    if (!bot) return;
    setRegenerating(true);
    setRegenError(null);
    const result = await regenerateBotToken(bot.id);
    setRegenerating(false);
    if (!result.ok) {
      setRegenError(result.error);
      return;
    }
    setFreshToken({
      appId: selected.id,
      botId: bot.id,
      userId: bot.userId,
      token: result.data.token,
    });
    setRegenOpen(false);
  };

  const handleCreateWebhook = async (event: React.FormEvent) => {
    event.preventDefault();
    const bot = selected?.bot;
    if (!bot) return;
    setCreatingWebhook(true);
    setWebhookError(null);
    setWebhookNotice(null);
    const result = await createBotWebhook(bot.id, webhookUrl, webhookEvents);
    setCreatingWebhook(false);
    if (!result.ok) {
      setWebhookError(result.error);
      return;
    }
    setWebhookUrl('');
    setWebhookEvents(['message.created']);
    setWebhookNotice('Webhook añadido.');
    setWebhooks((prev) => [result.data, ...prev]);
    setEventsTick((tick) => tick + 1);
  };

  const handleDeleteWebhook = async (id: string, url: string) => {
    if (!window.confirm(`¿Borrar el webhook ${url}?`)) return;
    setDeletingWebhookId(id);
    setWebhookError(null);
    setWebhookNotice(null);
    const result = await deleteBotWebhook(id);
    setDeletingWebhookId(null);
    if (!result.ok) {
      setWebhookError(result.error);
      return;
    }
    setWebhooks((prev) => prev.filter((hook) => hook.id !== id));
    setWebhookNotice('Webhook borrado.');
  };

  const handleCreateCommand = async (event: React.FormEvent) => {
    event.preventDefault();
    const bot = selected?.bot;
    if (!bot) return;
    setCreatingCommand(true);
    setCommandError(null);
    setCommandNotice(null);
    const result = await createBotCommand(bot.id, commandName, commandDescription);
    setCreatingCommand(false);
    if (!result.ok) {
      setCommandError(result.error);
      return;
    }
    setCommandName('');
    setCommandDescription('');
    setCommandNotice(`Comando /${result.data.name} añadido.`);
    setCommands((prev) =>
      [
        ...prev.filter(
          (cmd) => cmd.id !== result.data.id && cmd.name !== result.data.name,
        ),
        result.data,
      ].sort((a, b) => a.name.localeCompare(b.name)),
    );
    setCommandsTick((tick) => tick + 1);
  };

  const handleDeleteCommand = async (id: string, name: string) => {
    if (!window.confirm(`¿Borrar el comando /${name}?`)) return;
    setDeletingCommandId(id);
    setCommandError(null);
    setCommandNotice(null);
    const result = await deleteBotCommand(id);
    setDeletingCommandId(null);
    if (!result.ok) {
      setCommandError(result.error);
      return;
    }
    setCommands((prev) => prev.filter((cmd) => cmd.id !== id));
    setCommandNotice(`Comando /${name} borrado.`);
  };

  const selectedFreshToken =
    freshToken && selected && freshToken.appId === selected.id ? freshToken : null;

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-(--app-bg-1)">
      <header className="min-h-12 px-3 md:px-4 py-2 flex items-center justify-between gap-2 border-b border-white/10 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 className="w-5 h-5 text-[#F5B324] flex-shrink-0" aria-hidden />
          <h1 className="font-display font-bold text-(--app-text) text-sm md:text-base truncate">
            RYVAK Developer
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="h-9 px-2.5 rounded-lg bg-(--app-bg-3) text-(--app-text)/75 hover:text-(--app-text) text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          <span className="hidden sm:inline">Actualizar</span>
          <span className="sr-only sm:hidden">Actualizar aplicaciones</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="max-w-5xl mx-auto px-3 md:px-6 py-4 md:py-6">
          {loadError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-[#F5B324]/30 bg-[#F5B324]/10 px-3 py-2.5 text-xs text-[#F5B324] leading-relaxed"
            >
              <TriangleAlert className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden />
              <span className="flex-1">{loadError}</span>
              <button
                type="button"
                onClick={() => void load()}
                className="font-bold underline underline-offset-2 flex-shrink-0"
              >
                Reintentar
              </button>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-[250px_minmax(0,1fr)] items-start">
            {/* Lista de aplicaciones */}
            <aside className="min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-(--app-text)/50">
                  Mis aplicaciones
                </h2>
                <button
                  type="button"
                  onClick={openCreate}
                  className="h-8 px-2.5 rounded-lg bg-[#F5B324] text-[#0A0A0B] text-xs font-bold hover:bg-[#e0a51a] flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden />
                  Nueva app
                </button>
              </div>

              {loading && apps.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl bg-(--app-bg-2) border border-white/10 px-3 py-3 text-xs text-(--app-text)/60">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                  Cargando aplicaciones…
                </div>
              ) : apps.length === 0 ? (
                <p className="rounded-xl bg-(--app-bg-2) border border-white/10 px-3 py-3 text-xs text-(--app-text)/55 leading-relaxed">
                  Todavía no tienes aplicaciones. Crea una para obtener tu primer bot.
                </p>
              ) : (
                <div className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-visible pb-1 md:pb-0 scrollbar-none">
                  {apps.map((app) => {
                    const active = app.id === selectedAppId;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => setSelectedAppId(app.id)}
                        aria-current={active ? 'true' : undefined}
                        className={`text-left rounded-xl border px-3 py-2.5 flex items-center gap-2.5 transition-colors min-w-[190px] md:min-w-0 md:w-full ${
                          active
                            ? 'bg-[#F5B324]/10 border-[#F5B324]/40'
                            : 'bg-(--app-bg-2) border-white/10 hover:border-white/20'
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                            active
                              ? 'bg-[#F5B324] text-[#0A0A0B]'
                              : 'bg-[#F5B324]/15 text-[#F5B324]'
                          }`}
                        >
                          <Bot className="w-4 h-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-(--app-text) truncate">
                            {app.name}
                          </span>
                          <span className="block text-[11px] text-(--app-text)/50 truncate">
                            {app.bot ? app.bot.name : 'Sin bot'} ·{' '}
                            {serverCountLabel(app.installations.length)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Detalle de la aplicación */}
            <section className="min-w-0 space-y-4">
              {!selected ? (
                <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-6 text-center">
                  <span className="w-14 h-14 mx-auto rounded-2xl bg-[#F5B324]/15 border border-[#F5B324]/30 flex items-center justify-center text-[#F5B324] mb-3">
                    <Bot className="w-7 h-7" aria-hidden />
                  </span>
                  <h2 className="text-lg font-bold text-(--app-text)">Crea tu primera aplicación</h2>
                  <p className="mt-1.5 text-sm text-(--app-text)/60 max-w-md mx-auto leading-relaxed">
                    Cada aplicación trae un bot con su token. Podrás invitarlo a tus servidores y
                    hablar con la API.
                  </p>
                  <button
                    type="button"
                    onClick={openCreate}
                    className="mt-4 h-10 px-4 rounded-xl bg-[#F5B324] text-[#0A0A0B] text-sm font-bold hover:bg-[#e0a51a] inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" aria-hidden />
                    Nueva aplicación
                  </button>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 overflow-hidden">
                    <div className="p-4 flex items-start gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-xl bg-[#F5B324]/15 text-[#F5B324] flex items-center justify-center flex-shrink-0">
                        <Bot className="w-5 h-5" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-base md:text-lg font-bold text-(--app-text) break-words leading-tight">
                          {selected.name}
                        </h2>
                        <div className="mt-1 flex items-center gap-1.5 min-w-0">
                          <code className="text-[11px] font-mono text-(--app-text)/50 truncate">
                            {selected.bot?.name ?? 'Sin bot'}
                          </code>
                        </div>
                      </div>
                    </div>
                    <div
                      role="tablist"
                      aria-label="Secciones de la aplicación"
                      className="flex gap-0.5 sm:gap-1 px-2 sm:px-3 border-t border-white/10 overflow-x-auto scrollbar-none"
                    >
                      {(['general', 'bot', 'commands', 'events'] as const).map((item) => {
                        const active = tab === item;
                        return (
                          <button
                            key={item}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            aria-controls={`developer-panel-${item}`}
                            onClick={() => setTab(item)}
                            className={`px-2 sm:px-3 py-2.5 text-[13px] sm:text-sm font-semibold border-b-2 transition-colors flex-shrink-0 whitespace-nowrap ${
                              active
                                ? 'border-[#F5B324] text-(--app-text)'
                                : 'border-transparent text-(--app-text)/55 hover:text-(--app-text)'
                            }`}
                          >
                            {item === 'general'
                              ? 'General'
                              : item === 'bot'
                                ? 'Bot'
                                : item === 'commands'
                                  ? 'Comandos'
                                  : 'Eventos'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {tab === 'general' && (
                    <div
                      id="developer-panel-general"
                      role="tabpanel"
                      aria-label="General"
                      className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4 space-y-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <h3 className="text-sm font-bold text-(--app-text)">
                            Información general
                          </h3>
                          <button
                            type="button"
                            onClick={openEdit}
                            className="h-8 px-2.5 rounded-lg bg-(--app-bg-3) text-(--app-text)/75 hover:text-(--app-text) text-xs font-semibold flex items-center gap-1.5 flex-shrink-0 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden />
                            Editar
                          </button>
                        </div>
                        <dl className="grid sm:grid-cols-2 gap-3">
                          <div className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0">
                            <dt className="text-[11px] uppercase tracking-wider text-(--app-text)/45 font-semibold">
                              Nombre
                            </dt>
                            <dd className="mt-1 text-sm font-medium text-(--app-text) break-words">
                              {selected.name}
                            </dd>
                          </div>
                          <div className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0">
                            <dt className="text-[11px] uppercase tracking-wider text-(--app-text)/45 font-semibold">
                              Bot
                            </dt>
                            <dd className="mt-1 text-sm font-medium text-(--app-text) break-words">
                              {selected.bot?.name ?? 'Sin bot'}
                              {selected.bot && (
                                <span
                                  className={`ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    selected.bot.enabled
                                      ? 'bg-[#A3F51E]/15 text-[#A3F51E]'
                                      : 'bg-[#F04452]/15 text-[#F04452]'
                                  }`}
                                >
                                  {selected.bot.enabled ? 'Activo' : 'Desactivado'}
                                </span>
                              )}
                            </dd>
                          </div>
                          <div className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0">
                            <dt className="text-[11px] uppercase tracking-wider text-(--app-text)/45 font-semibold">
                              ID de la aplicación
                            </dt>
                            <dd className="mt-1 flex items-center gap-2 min-w-0">
                              <code className="flex-1 min-w-0 text-xs font-mono text-(--app-text)/75 break-all">
                                {selected.id}
                              </code>
                              <CopyButton
                                value={selected.id}
                                field="app-id"
                                label="Copiar ID de la aplicación"
                                copied={copied}
                                onCopy={copyValue}
                              />
                            </dd>
                          </div>
                          <div className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0">
                            <dt className="text-[11px] uppercase tracking-wider text-(--app-text)/45 font-semibold">
                              ID del bot
                            </dt>
                            <dd className="mt-1 flex items-center gap-2 min-w-0">
                              <code className="flex-1 min-w-0 text-xs font-mono text-(--app-text)/75 break-all">
                                {selected.bot?.id ?? '—'}
                              </code>
                              {selected.bot && (
                                <CopyButton
                                  value={selected.bot.id}
                                  field="bot-id"
                                  label="Copiar ID del bot"
                                  copied={copied}
                                  onCopy={copyValue}
                                />
                              )}
                            </dd>
                          </div>
                          <div className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0">
                            <dt className="text-[11px] uppercase tracking-wider text-(--app-text)/45 font-semibold">
                              Creada
                            </dt>
                            <dd className="mt-1 text-sm font-medium text-(--app-text)">
                              {formatDate(selected.createdAt)}
                            </dd>
                          </div>
                          <div className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0">
                            <dt className="text-[11px] uppercase tracking-wider text-(--app-text)/45 font-semibold">
                              Servidores
                            </dt>
                            <dd className="mt-1 text-sm font-medium text-(--app-text)">
                              {serverCountLabel(selected.installations.length)}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <div>
                        <h3 className="text-sm font-bold text-(--app-text) mb-1.5">Descripción</h3>
                        <p className="text-sm text-(--app-text)/60 leading-relaxed">
                          {selected.description || 'Sin descripción.'}
                        </p>
                      </div>

                      <div>
                        <h3 className="text-sm font-bold text-(--app-text) mb-2">
                          Permisos del bot
                        </h3>
                        <div className="flex flex-wrap gap-1.5">
                          {(selected.bot?.permissions ?? []).map((permission) => (
                            <span
                              key={permission}
                              className="px-2 py-1 rounded-lg bg-(--app-bg-1) border border-white/10 text-xs text-(--app-text)/75"
                            >
                              {permissionLabel(permission)}
                            </span>
                          ))}
                          {(selected.bot?.permissions ?? []).length === 0 && (
                            <span className="text-xs text-(--app-text)/50">Sin permisos.</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {tab === 'bot' && (
                    <div
                      id="developer-panel-bot"
                      role="tabpanel"
                      aria-label="Bot"
                      className="space-y-4"
                    >
                      {/* Identidad del bot */}
                      <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-11 h-11 rounded-full bg-[#F5B324]/15 text-[#F5B324] flex items-center justify-center flex-shrink-0">
                            <Bot className="w-5 h-5" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-bold text-(--app-text) break-words">
                              {selected.bot?.name ?? 'Sin bot'}
                            </h3>
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#7C3AED]/20 text-[#B794FF]">
                                <ShieldCheck className="w-3 h-3" aria-hidden />
                                BOT
                              </span>
                              <span className="text-[11px] text-(--app-text)/50">
                                {selected.bot?.lastUsedAt
                                  ? `Último uso: ${formatDate(selected.bot.lastUsedAt)}`
                                  : 'Todavía no ha usado la API'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {(selected.bot?.permissions ?? []).map((permission) => (
                            <span
                              key={permission}
                              className="px-2 py-1 rounded-lg bg-(--app-bg-1) border border-white/10 text-[11px] text-(--app-text)/70"
                            >
                              {permissionLabel(permission)}
                            </span>
                          ))}
                        </div>
                        {selected.bot && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleBot()}
                              disabled={botBusy}
                              className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                                selected.bot.enabled
                                  ? 'bg-[#F04452]/15 text-[#ff8a8d] hover:bg-[#F04452]/25'
                                  : 'bg-[#A3F51E]/15 text-[#A3F51E] hover:bg-[#A3F51E]/25'
                              }`}
                            >
                              {botBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                              ) : (
                                <Power className="w-3.5 h-3.5" aria-hidden />
                              )}
                              {selected.bot.enabled ? 'Desactivar bot' : 'Activar bot'}
                            </button>
                            {botError && (
                              <span role="alert" className="text-xs text-[#F04452]">
                                {botError}
                              </span>
                            )}
                            {botNotice && (
                              <span role="status" className="text-xs text-[#A3F51E]">
                                {botNotice}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Token */}
                      <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <KeyRound className="w-4 h-4 text-[#F5B324] flex-shrink-0" aria-hidden />
                            <h3 className="text-sm font-bold text-(--app-text)">Token del bot</h3>
                          </div>
                          {selected.bot && (
                            <button
                              type="button"
                              onClick={() => {
                                setRegenError(null);
                                setRegenOpen(true);
                              }}
                              className="h-8 px-2.5 rounded-lg bg-(--app-bg-3) text-(--app-text)/75 hover:text-(--app-text) text-xs font-semibold flex items-center gap-1.5 flex-shrink-0 transition-colors"
                            >
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden />
                              Regenerar token
                            </button>
                          )}
                        </div>
                        {selectedFreshToken ? (
                          <>
                            <p className="mt-2 text-xs text-(--app-text)/65 leading-relaxed">
                              Copia este token ahora y guárdalo en un lugar seguro. Por seguridad,{' '}
                              <strong className="text-(--app-text)">no se vuelve a mostrar</strong>.
                            </p>
                            <div className="mt-2 flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl bg-(--app-bg-1) border border-[#F5B324]/40 p-2.5">
                              <code
                                data-testid="bot-token"
                                className="flex-1 min-w-0 font-mono text-xs text-(--app-text) break-all select-all"
                              >
                                {selectedFreshToken.token}
                              </code>
                              <CopyButton
                                value={selectedFreshToken.token}
                                field="token"
                                label="Copiar token"
                                copied={copied}
                                onCopy={copyValue}
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="mt-2 text-xs text-(--app-text)/60 leading-relaxed">
                              El token solo se muestra una vez. Si lo perdiste, regenera uno nuevo:
                              el token anterior dejará de funcionar.
                            </p>
                            {tokenInfo?.prefix && (
                              <p className="mt-2 text-xs text-(--app-text)/65">
                                Token activo:{' '}
                                <code className="font-mono text-(--app-text)/85">
                                  {tokenInfo.prefix}…
                                </code>
                                {tokenInfo.createdAt && (
                                  <span className="text-(--app-text)/45">
                                    {' '}
                                    · desde el {formatDate(tokenInfo.createdAt)}
                                  </span>
                                )}
                              </p>
                            )}
                          </>
                        )}
                        {regenError && (
                          <p
                            role="alert"
                            className="mt-2 rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
                          >
                            {regenError}
                          </p>
                        )}
                      </div>

                      {/* Invitar a un servidor */}
                      <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4">
                        <div className="flex items-center gap-2">
                          <Server className="w-4 h-4 text-[#A3F51E]" aria-hidden />
                          <h3 className="text-sm font-bold text-(--app-text)">
                            Invitar el bot a un servidor
                          </h3>
                        </div>
                        <p className="mt-2 text-xs text-(--app-text)/60 leading-relaxed">
                          El bot se añade como miembro y podrá leer y enviar mensajes en los canales
                          de texto. Solo puedes añadirlo donde eres dueño o administrador.
                        </p>

                        {selected.bot && (
                          <fieldset className="mt-3">
                            <legend className="text-[11px] font-bold uppercase tracking-wider text-(--app-text)/45">
                              Permisos al invitar
                            </legend>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {(selected.bot.permissions ?? []).map((permission) => {
                                const checked = invitePerms.includes(permission);
                                return (
                                  <label
                                    key={permission}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-[#A3F51E]/10 border-[#A3F51E]/40 text-(--app-text)'
                                        : 'bg-(--app-bg-1) border-white/10 text-(--app-text)/60'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        setInviteError(null);
                                        setInviteOk(null);
                                        setInvitePerms((prev) =>
                                          prev.includes(permission)
                                            ? prev.filter((item) => item !== permission)
                                            : [...prev, permission],
                                        );
                                      }}
                                      className="accent-[#A3F51E]"
                                    />
                                    {permissionLabel(permission)}
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>
                        )}

                        {selected.bot && selected.bot.enabled ? (
                          availableSpaces.length > 0 ? (
                            <div className="mt-3 flex flex-col sm:flex-row gap-2">
                              <label htmlFor="bot-invite-space" className="sr-only">
                                Servidor
                              </label>
                              <select
                                id="bot-invite-space"
                                value={spaceChoice}
                                onChange={(event) => {
                                  setSpaceChoice(event.target.value);
                                  setInviteError(null);
                                  setInviteOk(null);
                                }}
                                disabled={installing}
                                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-(--app-bg-1) border border-white/10 text-sm text-(--app-text) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
                              >
                                {availableSpaces.map((space) => (
                                  <option key={space.id} value={space.id}>
                                    {space.icon} {space.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleInstall()}
                                disabled={installing || !spaceChoice}
                                className="h-10 px-4 rounded-xl bg-[#A3F51E] text-[#0A0A0B] text-sm font-bold hover:bg-[#8FD916] disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                              >
                                {installing ? (
                                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                                ) : (
                                  <Plus className="w-4 h-4" aria-hidden />
                                )}
                                Añadir a servidor
                              </button>
                            </div>
                          ) : (
                            <p className="mt-3 rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 text-xs text-(--app-text)/55 leading-relaxed">
                              {spaces.length === 0
                                ? 'No tienes servidores donde seas dueño o administrador.'
                                : 'El bot ya está en todos los servidores donde puedes añadirlo.'}
                            </p>
                          )
                        ) : (
                          <p className="mt-3 rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 text-xs text-(--app-text)/55">
                            Este bot está desactivado y no se puede invitar.
                          </p>
                        )}

                        {inviteError && (
                          <p
                            role="alert"
                            className="mt-2 rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
                          >
                            {inviteError}
                          </p>
                        )}
                        {inviteOk && (
                          <p
                            role="status"
                            className="mt-2 rounded-xl border border-[#A3F51E]/30 bg-[#A3F51E]/10 px-3 py-2.5 text-xs text-[#A3F51E] leading-relaxed"
                          >
                            {inviteOk}
                          </p>
                        )}

                        <div className="mt-4">
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-(--app-text)/45">
                            Servidores donde está instalado
                          </h4>
                          {selected.installations.length === 0 ? (
                            <p className="mt-2 text-xs text-(--app-text)/50">
                              Todavía no está en ningún servidor.
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-1.5">
                              {selected.installations.map((inst) => (
                                <li
                                  key={inst.spaceId}
                                  className="flex items-center gap-2.5 rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 min-w-0"
                                >
                                  <span className="w-8 h-8 rounded-lg bg-[#7C3AED]/20 text-[#B794FF] flex items-center justify-center text-xs font-bold flex-shrink-0">
                                    {inst.spaceIcon}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-medium text-(--app-text) truncate">
                                      {inst.spaceName}
                                    </span>
                                    <span className="block text-[11px] text-(--app-text)/50">
                                      Desde el {formatDate(inst.createdAt)} ·{' '}
                                      {inst.permissions.map(permissionLabel).join(', ')}
                                    </span>
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md bg-[#A3F51E]/15 text-[#A3F51E] text-[10px] font-bold flex-shrink-0">
                                    Instalado
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleRemoveInstallation(inst.spaceId, inst.spaceName)
                                    }
                                    disabled={removingSpaceId === inst.spaceId}
                                    aria-label={`Quitar bot de ${inst.spaceName}`}
                                    className="h-8 px-2 rounded-lg bg-[#F04452]/15 text-[#ff8a8d] hover:bg-[#F04452]/25 text-[11px] font-semibold flex items-center gap-1 flex-shrink-0 disabled:opacity-50 transition-colors"
                                  >
                                    {removingSpaceId === inst.spaceId ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" aria-hidden />
                                    )}
                                    Quitar
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {tab === 'commands' && (
                    <div
                      id="developer-panel-commands"
                      role="tabpanel"
                      aria-label="Comandos"
                      className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4 space-y-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Terminal className="w-4 h-4 text-[#F5B324]" aria-hidden />
                          <h3 className="text-sm font-bold text-(--app-text)">
                            Comandos de barra
                          </h3>
                        </div>
                        <p className="mt-2 text-xs text-(--app-text)/60 leading-relaxed">
                          Cuando alguien escribe{' '}
                          <code className="font-mono text-(--app-text)/80">
                            /nombre argumentos
                          </code>{' '}
                          en un canal del servidor, RYVAK guarda el mensaje y avisa a los webhooks
                          del bot suscritos a «Comando usado» con el comando, los argumentos y
                          quién lo usó.
                        </p>
                      </div>

                      {commandError && (
                        <p
                          role="alert"
                          className="rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
                        >
                          {commandError}
                        </p>
                      )}
                      {commandNotice && (
                        <p
                          role="status"
                          className="rounded-xl border border-[#A3F51E]/30 bg-[#A3F51E]/10 px-3 py-2.5 text-xs text-[#A3F51E] leading-relaxed"
                        >
                          {commandNotice}
                        </p>
                      )}

                      {commandsLoading && commands.length === 0 ? (
                        <div className="flex items-center gap-2 text-xs text-(--app-text)/60">
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                          Cargando comandos…
                        </div>
                      ) : commands.length === 0 ? (
                        <p className="rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 text-xs text-(--app-text)/55">
                          Todavía no hay comandos.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {commands.map((cmd) => (
                            <li
                              key={cmd.id}
                              className="flex items-center gap-2.5 rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 min-w-0"
                            >
                              <code className="text-sm font-mono font-semibold text-[#F5B324] flex-shrink-0">
                                /{cmd.name}
                              </code>
                              <span className="min-w-0 flex-1 text-xs text-(--app-text)/70 break-words">
                                {cmd.description || 'Sin descripción'}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCommand(cmd.id, cmd.name)}
                                disabled={deletingCommandId === cmd.id}
                                aria-label={`Borrar comando /${cmd.name}`}
                                className="h-8 px-2 rounded-lg bg-[#F04452]/15 text-[#ff8a8d] hover:bg-[#F04452]/25 text-[11px] font-semibold flex items-center gap-1 flex-shrink-0 disabled:opacity-50 transition-colors"
                              >
                                {deletingCommandId === cmd.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden />
                                )}
                                Borrar
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      {commandsError && (
                        <p
                          role="alert"
                          className="rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
                        >
                          {commandsError}
                        </p>
                      )}

                      {selected.bot && commands.length < MAX_COMMANDS_PER_BOT && (
                        <form
                          onSubmit={(event) => void handleCreateCommand(event)}
                          className="space-y-2 border-t border-white/10 pt-3"
                        >
                          <div className="flex flex-col sm:flex-row gap-2 items-start">
                            <div className="sm:w-44 flex-shrink-0">
                              <label
                                htmlFor="developer-command-name"
                                className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
                              >
                                Nombre
                              </label>
                              <div className="flex items-center gap-1">
                                <span className="text-sm font-mono text-(--app-text)/50" aria-hidden>
                                  /
                                </span>
                                <input
                                  id="developer-command-name"
                                  type="text"
                                  value={commandName}
                                  onChange={(event) => {
                                    setCommandName(event.target.value);
                                    setCommandError(null);
                                    setCommandNotice(null);
                                  }}
                                  maxLength={32}
                                  required
                                  placeholder="sorteo"
                                  autoComplete="off"
                                  className="w-full h-10 px-3 rounded-xl bg-(--app-bg-1) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
                                />
                              </div>
                            </div>
                            <div className="flex-1 min-w-0 w-full">
                              <label
                                htmlFor="developer-command-description"
                                className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
                              >
                                Descripción{' '}
                                <span className="text-(--app-text)/40 font-normal">(opcional)</span>
                              </label>
                              <input
                                id="developer-command-description"
                                type="text"
                                value={commandDescription}
                                onChange={(event) => {
                                  setCommandDescription(event.target.value);
                                  setCommandError(null);
                                  setCommandNotice(null);
                                }}
                                maxLength={100}
                                placeholder="Elige a un ganador"
                                autoComplete="off"
                                className="w-full h-10 px-3 rounded-xl bg-(--app-bg-1) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
                              />
                            </div>
                          </div>
                          <button
                            type="submit"
                            disabled={creatingCommand}
                            className="h-10 px-4 rounded-xl bg-[#A3F51E] text-[#0A0A0B] text-sm font-bold hover:bg-[#8FD916] disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                          >
                            {creatingCommand && (
                              <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                            )}
                            Añadir comando
                          </button>
                        </form>
                      )}
                      {selected.bot && commands.length >= MAX_COMMANDS_PER_BOT && (
                        <p className="text-[11px] text-(--app-text)/45">
                          Llegaste al máximo de {MAX_COMMANDS_PER_BOT} comandos por bot.
                        </p>
                      )}
                    </div>
                  )}

                  {tab === 'events' && (
                    <div
                      id="developer-panel-events"
                      role="tabpanel"
                      aria-label="Eventos"
                      className="space-y-4"
                    >
                      {/* Webhooks */}
                      <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4">
                        <div className="flex items-center gap-2">
                          <Webhook className="w-4 h-4 text-[#A3F51E]" aria-hidden />
                          <h3 className="text-sm font-bold text-(--app-text)">Webhooks</h3>
                        </div>
                        <p className="mt-2 text-xs text-(--app-text)/60 leading-relaxed">
                          RYVAK envía un aviso a tu URL cuando pasa algo en un servidor donde está
                          el bot. Cada aviso lleva la cabecera{' '}
                          <code className="font-mono text-(--app-text)/80">X-RYVAK-Signature</code>{' '}
                          con <code className="font-mono text-(--app-text)/80">sha256=</code> y la
                          firma HMAC-SHA256 del cuerpo con el secreto del webhook.
                        </p>

                        {eventsLoading && webhooks.length === 0 ? (
                          <div className="mt-3 flex items-center gap-2 text-xs text-(--app-text)/60">
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                            Cargando webhooks…
                          </div>
                        ) : webhooks.length === 0 ? (
                          <p className="mt-3 rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 text-xs text-(--app-text)/55">
                            Todavía no hay webhooks.
                          </p>
                        ) : (
                          <ul className="mt-3 space-y-2">
                            {webhooks.map((hook) => (
                              <li
                                key={hook.id}
                                className="rounded-xl bg-(--app-bg-1) border border-white/10 p-3 min-w-0 space-y-2"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <code className="flex-1 min-w-0 text-xs font-mono text-(--app-text)/85 break-all">
                                    {hook.url}
                                  </code>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteWebhook(hook.id, hook.url)}
                                    disabled={deletingWebhookId === hook.id}
                                    aria-label={`Borrar webhook ${hook.url}`}
                                    className="h-8 px-2 rounded-lg bg-[#F04452]/15 text-[#ff8a8d] hover:bg-[#F04452]/25 text-[11px] font-semibold flex items-center gap-1 flex-shrink-0 disabled:opacity-50 transition-colors"
                                  >
                                    {deletingWebhookId === hook.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" aria-hidden />
                                    )}
                                    Borrar
                                  </button>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {hook.events.map((eventName) => (
                                    <span
                                      key={eventName}
                                      className="px-2 py-0.5 rounded-md bg-[#A3F51E]/15 text-[#A3F51E] text-[10px] font-bold"
                                    >
                                      {webhookEventLabel(eventName)}
                                    </span>
                                  ))}
                                  <span className="text-[11px] text-(--app-text)/45">
                                    Desde el {formatDate(hook.createdAt)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[11px] text-(--app-text)/45 flex-shrink-0">
                                    Secreto:
                                  </span>
                                  <code className="flex-1 min-w-0 text-[11px] font-mono text-(--app-text)/60 break-all">
                                    {hook.secret}
                                  </code>
                                  <CopyButton
                                    value={hook.secret}
                                    field={`secret-${hook.id}`}
                                    label="Copiar secreto del webhook"
                                    copied={copied}
                                    onCopy={copyValue}
                                  />
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        {selected.bot && webhooks.length < MAX_WEBHOOKS_PER_BOT && (
                          <form
                            onSubmit={(event) => void handleCreateWebhook(event)}
                            className="mt-4 space-y-2 border-t border-white/10 pt-3"
                          >
                            <label
                              htmlFor="developer-webhook-url"
                              className="block text-xs font-semibold text-(--app-text)/75"
                            >
                              URL del webhook
                            </label>
                            <input
                              id="developer-webhook-url"
                              type="url"
                              value={webhookUrl}
                              onChange={(event) => {
                                setWebhookUrl(event.target.value);
                                setWebhookError(null);
                                setWebhookNotice(null);
                              }}
                              placeholder="https://mi-servidor.com/webhook"
                              maxLength={500}
                              required
                              autoComplete="off"
                              className="w-full h-10 px-3 rounded-xl bg-(--app-bg-1) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
                            />
                            <fieldset>
                              <legend className="text-[11px] font-bold uppercase tracking-wider text-(--app-text)/45">
                                Eventos
                              </legend>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {WEBHOOK_EVENTS.map((item) => {
                                  const checked = webhookEvents.includes(item.value);
                                  return (
                                    <label
                                      key={item.value}
                                      title={item.hint}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-[#A3F51E]/10 border-[#A3F51E]/40 text-(--app-text)'
                                          : 'bg-(--app-bg-1) border-white/10 text-(--app-text)/60'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setWebhookError(null);
                                          setWebhookNotice(null);
                                          setWebhookEvents((prev) =>
                                            prev.includes(item.value)
                                              ? prev.filter((value) => value !== item.value)
                                              : [...prev, item.value],
                                          );
                                        }}
                                        className="accent-[#A3F51E]"
                                      />
                                      {item.label}
                                    </label>
                                  );
                                })}
                              </div>
                            </fieldset>
                            {webhookError && (
                              <p
                                role="alert"
                                className="rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
                              >
                                {webhookError}
                              </p>
                            )}
                            {webhookNotice && (
                              <p
                                role="status"
                                className="rounded-xl border border-[#A3F51E]/30 bg-[#A3F51E]/10 px-3 py-2.5 text-xs text-[#A3F51E] leading-relaxed"
                              >
                                {webhookNotice}
                              </p>
                            )}
                            <button
                              type="submit"
                              disabled={creatingWebhook}
                              className="h-10 px-4 rounded-xl bg-[#A3F51E] text-[#0A0A0B] text-sm font-bold hover:bg-[#8FD916] disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                            >
                              {creatingWebhook && (
                                <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                              )}
                              Añadir webhook
                            </button>
                          </form>
                        )}
                        {selected.bot && webhooks.length >= MAX_WEBHOOKS_PER_BOT && (
                          <p className="mt-3 text-[11px] text-(--app-text)/45">
                            Llegaste al máximo de {MAX_WEBHOOKS_PER_BOT} webhooks por bot.
                          </p>
                        )}
                      </div>

                      {/* Actividad reciente */}
                      <div className="rounded-2xl bg-(--app-bg-2) border border-white/10 p-4">
                        <div className="flex items-center gap-2">
                          <Activity className="w-4 h-4 text-[#F5B324]" aria-hidden />
                          <h3 className="text-sm font-bold text-(--app-text)">
                            Actividad reciente
                          </h3>
                        </div>
                        <p className="mt-2 text-xs text-(--app-text)/60 leading-relaxed">
                          Llamadas a la API y envíos de webhooks de los últimos 30 días.
                        </p>
                        {eventsError && (
                          <p
                            role="alert"
                            className="mt-2 rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
                          >
                            {eventsError}
                          </p>
                        )}
                        {eventsLoading && audit.length === 0 ? (
                          <div className="mt-3 flex items-center gap-2 text-xs text-(--app-text)/60">
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                            Cargando actividad…
                          </div>
                        ) : audit.length === 0 ? (
                          <p className="mt-3 rounded-xl bg-(--app-bg-1) border border-white/10 px-3 py-2.5 text-xs text-(--app-text)/55">
                            Sin actividad todavía.
                          </p>
                        ) : (
                          <ul className="mt-3 divide-y divide-white/5">
                            {audit.map((entry) => (
                              <li key={entry.id} className="py-2 flex items-start gap-2 min-w-0">
                                <span
                                  className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                                    entry.ok ? 'bg-[#A3F51E]' : 'bg-[#F04452]'
                                  }`}
                                  aria-hidden
                                />
                                <span className="min-w-0 flex-1">
                                  <code className="block text-xs font-mono text-(--app-text)/85 break-all">
                                    {entry.action}
                                  </code>
                                  <span className="block text-[11px] text-(--app-text)/45">
                                    {formatDateTime(entry.createdAt)}
                                    {!entry.ok && typeof entry.detail.error === 'string'
                                      ? ` · ${entry.detail.error}`
                                      : ''}
                                  </span>
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      </div>

      <Modal
        open={editOpen}
        onClose={() => {
          if (!savingEdit) setEditOpen(false);
        }}
        title="Editar aplicación"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              disabled={savingEdit}
              className="h-10 px-4 rounded-xl bg-(--app-bg-3) text-(--app-text)/80 hover:text-(--app-text) text-sm font-semibold disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="developer-edit-form"
              disabled={savingEdit}
              className="h-10 px-4 rounded-xl bg-[#F5B324] text-[#0A0A0B] text-sm font-bold hover:bg-[#e0a51a] disabled:opacity-50 inline-flex items-center gap-2"
            >
              {savingEdit && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              Guardar cambios
            </button>
          </>
        }
      >
        <form id="developer-edit-form" onSubmit={(event) => void handleSaveEdit(event)} className="space-y-4">
          <div>
            <label
              htmlFor="developer-edit-name"
              className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
            >
              Nombre de la aplicación
            </label>
            <input
              id="developer-edit-name"
              type="text"
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              maxLength={80}
              required
              autoComplete="off"
              className="w-full h-10 px-3 rounded-xl bg-(--app-bg-2) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
            />
          </div>
          {selected?.bot && (
            <div>
              <label
                htmlFor="developer-edit-bot-name"
                className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
              >
                Nombre del bot
              </label>
              <input
                id="developer-edit-bot-name"
                type="text"
                value={editBotName}
                onChange={(event) => setEditBotName(event.target.value)}
                maxLength={80}
                required
                autoComplete="off"
                className="w-full h-10 px-3 rounded-xl bg-(--app-bg-2) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
              />
            </div>
          )}
          <div>
            <label
              htmlFor="developer-edit-description"
              className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
            >
              Descripción <span className="text-(--app-text)/40 font-normal">(opcional)</span>
            </label>
            <textarea
              id="developer-edit-description"
              value={editDescription}
              onChange={(event) => setEditDescription(event.target.value)}
              maxLength={280}
              rows={3}
              placeholder="Para qué sirve tu bot"
              className="w-full px-3 py-2.5 rounded-xl bg-(--app-bg-2) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324] resize-none"
            />
            <p className="mt-1 text-[11px] text-(--app-text)/45 text-right">
              {editDescription.length}/280
            </p>
          </div>
          {editError && (
            <p
              role="alert"
              className="rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
            >
              {editError}
            </p>
          )}
        </form>
      </Modal>

      <Modal
        open={regenOpen}
        onClose={() => {
          if (!regenerating) setRegenOpen(false);
        }}
        title="Regenerar token"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRegenOpen(false)}
              disabled={regenerating}
              className="h-10 px-4 rounded-xl bg-(--app-bg-3) text-(--app-text)/80 hover:text-(--app-text) text-sm font-semibold disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleRegenerate()}
              disabled={regenerating}
              className="h-10 px-4 rounded-xl bg-[#F5B324] text-[#0A0A0B] text-sm font-bold hover:bg-[#e0a51a] disabled:opacity-50 inline-flex items-center gap-2"
            >
              {regenerating && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              Regenerar token
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-(--app-text)/70 leading-relaxed">
          <p>
            Se generará un token nuevo para{' '}
            <strong className="text-(--app-text)">{selected?.bot?.name ?? 'el bot'}</strong>.
          </p>
          <p>
            El token actual dejará de funcionar al instante. El token nuevo se mostrará{' '}
            <strong className="text-(--app-text)">una sola vez</strong>: cópialo y guárdalo.
          </p>
          {regenError && (
            <p
              role="alert"
              className="rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
            >
              {regenError}
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        title="Nueva aplicación"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
              className="h-10 px-4 rounded-xl bg-(--app-bg-3) text-(--app-text)/80 hover:text-(--app-text) text-sm font-semibold disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="developer-create-form"
              disabled={creating}
              className="h-10 px-4 rounded-xl bg-[#F5B324] text-[#0A0A0B] text-sm font-bold hover:bg-[#e0a51a] disabled:opacity-50 inline-flex items-center gap-2"
            >
              {creating && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              Crear bot
            </button>
          </>
        }
      >
        <form id="developer-create-form" onSubmit={(event) => void handleCreate(event)} className="space-y-4">
          <div>
            <label
              htmlFor="developer-app-name"
              className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
            >
              Nombre de la aplicación
            </label>
            <input
              id="developer-app-name"
              type="text"
              value={appName}
              onChange={(event) => setAppName(event.target.value)}
              maxLength={80}
              required
              placeholder="Mi bot de RYVAK"
              autoComplete="off"
              className="w-full h-10 px-3 rounded-xl bg-(--app-bg-2) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
            />
          </div>
          <div>
            <label
              htmlFor="developer-bot-name"
              className="block text-xs font-semibold text-(--app-text)/75 mb-1.5"
            >
              Nombre del bot <span className="text-(--app-text)/40 font-normal">(opcional)</span>
            </label>
            <input
              id="developer-bot-name"
              type="text"
              value={botName}
              onChange={(event) => setBotName(event.target.value)}
              maxLength={80}
              placeholder="Igual al de la aplicación"
              autoComplete="off"
              className="w-full h-10 px-3 rounded-xl bg-(--app-bg-2) border border-white/10 text-sm text-(--app-text) placeholder:text-(--app-text)/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B324]"
            />
          </div>
          <div className="flex items-start gap-2 rounded-xl bg-[#F5B324]/10 border border-[#F5B324]/25 px-3 py-2.5 text-xs text-[#F5B324] leading-relaxed">
            <KeyRound className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden />
            <span>
              El token del bot se muestra una sola vez al crearlo. Tenlo listo para guardarlo.
            </span>
          </div>
          {createError && (
            <p
              role="alert"
              className="rounded-xl border border-[#F04452]/30 bg-[#F04452]/10 px-3 py-2.5 text-xs text-[#F04452] leading-relaxed"
            >
              {createError}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
}
