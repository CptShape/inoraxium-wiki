import {systemFor} from '../lib/characterSystems';
import {statusCategories,statusRoots,assignedCategory,statusColor,unassignedStatus} from '../lib/statusCategories';
import { useCharacterManager } from '../lib/useCharacterManager';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Copy, Dices, FolderOpen, ImageIcon, Layers3, PackageCheck, Power, Search, Shield, Sparkles, Trash2 } from 'lucide-react';
import {
  CharacterAction,
  CharacterDiceMacro,
  CharacterData,
  CharacterEntryFolder,
  CharacterGeneralItem,
  CharacterInventoryItem,
  CharacterLocalVariable,
  CharacterSpell,
  CharacterStatus,
  StatusEffect,
} from '../types/character';
import { loadCharacterById, loadUserDiceSettings, subscribeCharacterById, updateCharacterFields, UserDiceSettings } from '../lib/firestore';
import { authProvider } from '../lib/auth';
import { buildCharacterFormulaContext, buildCharacterSheetSyncValues, buildLocalVariableContext, evalCharacterFormula, evalCharacterRollFormula, getCharacterBarMode } from '../lib/characterContext';
import { getPixhostDirectImageUrl, isDirectImageUrl } from '../lib/pixhost';
import { QuickTools } from './QuickTools';
import { HomebrewObjectTools } from './HomebrewObjectTools';
import { downloadJsonFile } from '../lib/jsonTransfer';
import { DEFAULT_CHARACTER_SYNC_SHEET_ID, DEFAULT_CHARACTER_SYNC_TAB_NAME, syncCharacterSheet } from '../lib/characterSheetSync';
import { HomebrewPageNav, HomebrewPageId } from './HomebrewPageNav';
import { getCachedHomebrewCharacter, setCachedHomebrewCharacter } from '../lib/homebrewCharacterCache';
import { apiUrl } from '../lib/api';

export type HomebrewLibraryCategory = 'general-items' | 'inventory' | 'statuses' | 'spells';

interface HomebrewLibraryViewerProps {
  category: HomebrewLibraryCategory;
  characterId: string;
  selectedKind?: string;
  selectedEntryId?: string;
  onBack?: () => void;
}

type LibraryEntry =
  | { kind: 'general-item'; entry: CharacterGeneralItem; folderLabel: string; folderId?: string | null; folderColor?: string }
  | { kind: 'inventory-item'; entry: CharacterInventoryItem; folderLabel: string; folderId?: string | null; folderColor?: string }
  | { kind: 'spell'; entry: CharacterSpell; folderLabel: string; folderId?: string | null; folderColor?: string }
  | { kind: 'status'; entry: CharacterStatus; folderLabel: string; folderId?: string | null; folderColor?: string; statusAccent?:string };

interface RollStep {
  label: string;
  value: number;
  detail?: string;
}

interface RollResult {
  macroName: string;
  formula: string;
  steps: RollStep[];
  total: number;
  timestamp: number;
  description?: string;
  outcome?: 'success' | 'failure';
  dc?: number;
  rollTotal?: number;
}

interface BarUpdateResult {
  barId: string;
  barName: string;
  formula: string;
  delta: number;
  previousValue: number;
  nextValue: number;
  timestamp: number;
}

interface ItemUpdateResult {
  itemId: string;
  itemName: string;
  formula: string;
  delta: number;
  previousQuantity: number;
  nextQuantity: number;
  timestamp: number;
}

interface ItemUpdateChoice {
  id: string;
  name: string;
  quantity: number;
  kind: 'generalItems' | 'inventory' | 'missing';
}

interface StatusExportPayload {
  schema: 'inoraxium-character-entry';
  version: 1;
  kind: 'status';
  exportedAt: string;
  sourceCharacterName?: string;
  folderName?: string | null;
  entry: CharacterStatus;
}

interface DiceRoll {
  notation: string;
  rolls: number[];
  kept: number[];
  dropped: number[];
  sum: number;
}

interface FolderGroup {
  key: string;
  label: string;
  depth: number;
  color?: string;
  entries: LibraryEntry[];
}

interface LibraryFilterTab {
  id: string;
  label: string;
  color?: string;
}

const statusDurationLabels: Record<string, string> = {
  custom: 'Custom',
  round: 'Round',
  battle: 'Battle',
  'short-rest': 'Short Rest',
  'long-rest': 'Long Rest',
  minute: 'Minute',
};

const formatStatusDuration = (status: Partial<CharacterStatus>): string => {
  const duration = status.duration || '';
  const type = status.durationType || 'custom';
  if (type === 'custom') return duration || 'No duration';
  const label = statusDurationLabels[type] || 'Duration';
  return `${duration || '0'} ${label}${duration === '1' ? '' : 's'}`;
};

const parchmentBackground = {
  backgroundImage:
    "radial-gradient(circle at top left, rgba(120,53,15,0.12), transparent 35%), linear-gradient(180deg, rgba(245,232,197,0.98) 0%, rgba(235,219,184,0.98) 100%)",
};

const sectionClass =
  'rounded-2xl border border-amber-900/20 bg-white/45 p-5 shadow-[0_18px_36px_rgba(68,38,17,0.12)] backdrop-blur-[1px]';

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const rollDice = (notation: string): DiceRoll => {
  const match = notation.match(/^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i);
  if (!match) throw new Error(`Invalid dice notation: ${notation}`);
  const count = parseInt(match[1] || '1', 10);
  const sides = parseInt(match[2], 10);
  const keepMode = match[3]?.toLowerCase();
  const keepCount = match[4] ? parseInt(match[4], 10) : 0;
  const rolls = Array.from({ length: count }, () => Math.floor(Math.random() * sides) + 1);
  let kept = [...rolls];
  let dropped: number[] = [];
  if (keepMode && keepCount > 0 && keepCount < count) {
    const indexed = rolls.map((value, index) => ({ value, index }));
    indexed.sort((left, right) => keepMode === 'kh' ? right.value - left.value : left.value - right.value);
    const keptIndices = new Set(indexed.slice(0, keepCount).map(item => item.index));
    kept = rolls.filter((_value, index) => keptIndices.has(index));
    dropped = rolls.filter((_value, index) => !keptIndices.has(index));
  }
  return { notation, rolls, kept, dropped, sum: kept.reduce((sum, value) => sum + value, 0) };
};

const categoryMeta: Record<HomebrewLibraryCategory, { title: string; subtitle: string; accent: string; icon: React.ReactNode }> = {
  'general-items': {
    title: 'General Items Library',
    subtitle: 'All shared consumables, keys, and misc items in one compact catalogue.',
    accent: '#9a6a31',
    icon: <Layers3 size={18} />,
  },
  inventory: {
    title: 'Inventory',
    subtitle: 'Character inventory with item images, folders, rarity, quantity, and quick details.',
    accent: '#7c4b1f',
    icon: <Shield size={18} />,
  },
  statuses: {
    title: 'Statuses',
    subtitle: 'Condition cards for the current character, collected into one browseable board.',
    accent: '#b45309',
    icon: <Sparkles size={18} />,
  },
  spells: {
    title: 'Spells',
    subtitle: 'Folder-organized spell cards for quick browsing and handoff.',
    accent: '#6b21a8',
    icon: <BookOpen size={18} />,
  },
};

const rarityColors: Record<string, string> = {
  common: '#78716c',
  uncommon: '#16a34a',
  rare: '#2563eb',
  epic: '#9333ea',
  legendary: '#d97706',
  mythical: '#dc2626',
  unique: '#0891b2',
};

const getEntryName = (entry: LibraryEntry) => entry.entry.name || 'Unnamed Entry';

const getEntryAccentColor = (entry: LibraryEntry): string => {
  if (entry.kind === 'spell') return entry.entry.color || '#6b21a8';
  if (entry.kind === 'status') return entry.statusAccent||entry.folderColor||unassignedStatus.color;
  if ('rarity' in entry.entry) return rarityColors[entry.entry.rarity || 'common'] || rarityColors.common;
  return '#9a6a31';
};

const getEntryImageUrl = (entry: LibraryEntry['entry']): string => (
  (() => {
    const imageUrl = 'homebrewImageUrl' in entry && typeof entry.homebrewImageUrl === 'string'
      ? entry.homebrewImageUrl
      : '';
    const thumbUrl = 'homebrewImageThumbUrl' in entry && typeof entry.homebrewImageThumbUrl === 'string'
      ? entry.homebrewImageThumbUrl
      : '';
    if (imageUrl && isDirectImageUrl(imageUrl)) return imageUrl;
    return thumbUrl ? getPixhostDirectImageUrl(imageUrl || thumbUrl, thumbUrl) : imageUrl;
  })()
);

const getEntryThumbUrl = (entry: LibraryEntry['entry']): string => (
  'homebrewImageThumbUrl' in entry && typeof entry.homebrewImageThumbUrl === 'string' && entry.homebrewImageThumbUrl
    ? entry.homebrewImageThumbUrl
    : getEntryImageUrl(entry)
);

const sendToDiscord = async (webhookUrl: string, characterName: string, result: RollResult): Promise<string | null> => {
  try {
    const response = await fetch(apiUrl('/api/send-dice'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl, characterName, result }),
    });
    const data = await response.json().catch(() => ({}));
    return response.ok ? null : data.error || `Server error ${response.status}`;
  } catch {
    return 'Server connection error. Ensure the API route is deployed.';
  }
};

const getFolderInfo = (folderId: string | null | undefined, folders: CharacterEntryFolder[]) => {
  if (!folderId) return { key: 'root', label: 'Unfoldered', depth: 0, color: undefined as string | undefined };

  const segments: CharacterEntryFolder[] = [];
  let current = folders.find((folder) => folder.id === folderId) || null;
  while (current) {
    const currentFolder: CharacterEntryFolder = current;
    segments.unshift(currentFolder);
    current = currentFolder.parentId ? folders.find((folder) => folder.id === currentFolder.parentId) || null : null;
  }

  return {
    key: folderId,
    label: segments.map((segment) => segment.name || 'Untitled Folder').join(' / ') || 'Unfoldered',
    depth: Math.max(0, segments.length - 1),
    color: segments[segments.length - 1]?.color,
  };
};

const isFolderWithin = (
  folderId: string | null | undefined,
  targetFolderId: string,
  folders: CharacterEntryFolder[],
): boolean => {
  let currentId = folderId || null;
  while (currentId) {
    if (currentId === targetFolderId) return true;
    const folder = folders.find((item) => item.id === currentId);
    currentId = folder?.parentId || null;
  }
  return false;
};

const getSearchHaystack = (entry: LibraryEntry): string => {
  const base = [
    entry.entry.name,
    'description' in entry.entry ? entry.entry.description : '',
    entry.folderLabel,
  ];

  if ('rarity' in entry.entry) base.push(entry.entry.rarity || '');
  if ('level' in entry.entry) base.push(entry.entry.level || '');
  if ('duration' in entry.entry) base.push(formatStatusDuration(entry.entry));

  return base.join(' ').toLowerCase();
};

const buildFolderGroups = (entries: LibraryEntry[]): FolderGroup[] => {
  const groups = new Map<string, FolderGroup>();

  entries.forEach((entry) => {
    const groupKey = `${entry.folderLabel}-${entry.kind}`;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.entries.push(entry);
      return;
    }

    groups.set(groupKey, {
      key: groupKey,
      label: entry.folderLabel,
      depth: entry.folderLabel.includes(' / ') ? entry.folderLabel.split(' / ').length - 1 : 0,
      color: entry.folderColor,
      entries: [entry],
    });
  });

  return Array.from(groups.values()).sort((left, right) => left.label.localeCompare(right.label, undefined, { sensitivity: 'base' }));
};

const parseItemUpdateIds = (effect: StatusEffect): string[] => {
  const sourceIds = effect.itemUpdateArrayMode
    ? (effect.itemUpdateIds && effect.itemUpdateIds.length > 0 ? effect.itemUpdateIds : [effect.targetId || ''])
    : [effect.targetId || ''];
  return Array.from(new Set(
    sourceIds
      .flatMap(id => id.split(/[\r\n,]+/))
      .map(id => id.trim())
      .filter(Boolean)
  ));
};

const renderEffectPill = (
  effect: StatusEffect,
  index: number,
  canApplyStatuses = false,
  onApplyStatus?: (effect: StatusEffect, effectIndex: number) => void,
  resolveEffectTargetLabel?: (effect: StatusEffect) => string,
  autoStatusEffect = false,
  onShowAppliedStatuses?: (effect: StatusEffect, effectIndex: number) => void,
  onPreviewStatus?: (effect: StatusEffect) => void,
  onApplyBarUpdate?: (effect: StatusEffect, effectIndex: number) => void,
  onApplyItemUpdate?: (effect: StatusEffect, effectIndex: number) => void,
) => {
  const targetLabel = resolveEffectTargetLabel?.(effect) || effect.targetLabel || effect.targetId || 'unknown_target';
  if (effect.effectType === 'status') {
    return (
      <div
        key={`effect-${index}`}
        role="button"
        tabIndex={0}
        onClick={() => onPreviewStatus?.(effect)}
        onContextMenu={(event) => {
          event.preventDefault();
          onShowAppliedStatuses?.(effect, index);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onPreviewStatus?.(effect);
          }
        }}
        className="flex cursor-pointer flex-wrap items-center gap-2 rounded-xl border border-violet-900/15 bg-violet-100/40 px-3 py-2 text-sm text-stone-800 transition hover:border-violet-700/30 hover:bg-violet-100/70"
        title="Left click to export. Right click to see applied statuses."
      >
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            if (!autoStatusEffect) onApplyStatus?.(effect, index);
          }}
          disabled={autoStatusEffect || !canApplyStatuses || !effect.statusEntry}
          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
            autoStatusEffect
              ? 'border-emerald-800/30 bg-emerald-100/70 text-emerald-950'
              : 'border-violet-800/30 bg-violet-100/70 text-violet-950 hover:bg-violet-200/80'
          }`}
          title={autoStatusEffect ? 'Automatically applied while the source is active/equipped' : 'Apply this status now'}
        >
          {autoStatusEffect ? 'Auto' : 'Apply'}
        </button>
        <span className="font-bold text-violet-950">Status:</span>
        <span className="font-semibold text-violet-950 underline decoration-violet-500/30 underline-offset-4">
          {effect.statusName || effect.statusEntry?.name || effect.targetId || 'Imported status'}
        </span>
      </div>
    );
  }

  if (effect.effectType === 'bar-update') {
    return (
      <button
        key={`effect-${index}`}
        type="button"
        onClick={() => onApplyBarUpdate?.(effect, index)}
        disabled={!onApplyBarUpdate}
        className="w-full rounded-xl border border-sky-900/15 bg-sky-100/45 px-3 py-2 text-left text-sm text-stone-800 transition hover:border-sky-700/35 hover:bg-sky-100/75 disabled:cursor-not-allowed disabled:opacity-60"
        title="Apply bar update"
      >
        <span className="font-bold text-sky-950">Bar:</span> {targetLabel || effect.barUpdateDescription || 'Target bar'} {effect.value || '0'}
      </button>
    );
  }

  if (effect.effectType === 'item-update') {
    const ids = parseItemUpdateIds(effect);
    const itemLabel = effect.itemUpdateArrayMode
      ? ids.length > 0 ? `${ids.length} item${ids.length === 1 ? '' : 's'}` : 'Choose item'
      : effect.targetId || 'Item ID';
    return (
      <button
        key={`effect-${index}`}
        type="button"
        onClick={() => onApplyItemUpdate?.(effect, index)}
        disabled={!onApplyItemUpdate}
        className="w-full rounded-xl border border-emerald-900/15 bg-emerald-100/45 px-3 py-2 text-left text-sm text-stone-800 transition hover:border-emerald-700/35 hover:bg-emerald-100/75 disabled:cursor-not-allowed disabled:opacity-60"
        title="Apply item quantity update"
      >
        <span className="font-bold text-emerald-950">Item:</span> {itemLabel} <span className="font-mono text-amber-900">{effect.value || '0'}</span>
      </button>
    );
  }

  return (
    <div key={`effect-${index}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-700/10 bg-stone-100/55 px-3 py-2 text-sm text-stone-800">
      <span className="rounded-full border border-stone-700/15 bg-white/65 px-2 py-1 font-mono text-emerald-800">
        {targetLabel}
      </span>
      <span className="font-mono text-amber-900">{effect.value || '0'}</span>
      <span className="text-xs uppercase tracking-[0.16em] text-stone-600">
        {(effect.active ?? true) ? 'Active' : 'Inactive'}
      </span>
    </div>
  );
};

const renderActionBlock = (
  action: CharacterAction,
  localVariables: CharacterLocalVariable[] | undefined,
  canApplyStatuses: boolean,
  onRollMacro: (macro: CharacterDiceMacro, localVariables?: CharacterLocalVariable[], namePrefix?: string, description?: string) => void,
  onApplyStatus: (effect: StatusEffect, effectIndex: number) => void,
  onEditActionUsage?: (action: CharacterAction) => void,
  resolveEffectTargetLabel?: (effect: StatusEffect) => string,
  autoStatusEffect = false,
  onShowAppliedStatuses?: (effect: StatusEffect, effectIndex: number) => void,
  onPreviewStatus?: (effect: StatusEffect) => void,
  onApplyBarUpdate?: (effect: StatusEffect, effectIndex: number) => void,
  onApplyItemUpdate?: (effect: StatusEffect, effectIndex: number) => void,
) => (
  <div key={action.id} className="rounded-xl border border-amber-900/15 bg-black/5 p-4">
    <div className="mb-2 flex flex-wrap items-center gap-3">
      <h4 className="text-lg font-bold text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>
        {action.name || 'Unnamed Action'}
      </h4>
      {action.cost && (
        <span className="rounded-full border border-amber-900/20 bg-amber-100/70 px-2.5 py-1 text-xs uppercase tracking-[0.18em] text-amber-900">
          Cost: {action.cost}
        </span>
      )}
      {(action.usageRemaining || action.maxUsage) && (
        <button
          type="button"
          onClick={() => onEditActionUsage?.(action)}
          className="rounded-full border border-stone-700/15 bg-stone-100/75 px-2.5 py-1 text-xs uppercase tracking-[0.18em] text-stone-700 transition hover:border-cyan-700/30 hover:bg-cyan-100/60"
          title="Edit remaining uses"
        >
          Uses: {action.usageRemaining || '0'} / {action.maxUsage || '—'}
        </button>
      )}
      {action.replenishTrigger && (
        <span className="rounded-full border border-emerald-900/15 bg-emerald-100/60 px-2.5 py-1 text-xs uppercase tracking-[0.18em] text-emerald-900">
          Replenish: {action.replenishTrigger}{action.replenishAmount ? ` +${action.replenishAmount}` : ''}
        </span>
      )}
    </div>
    {action.description && (
      <p className="whitespace-pre-wrap text-[15px] leading-7 text-stone-800">{action.description}</p>
    )}
    {(action.macros || []).length > 0 && (
      <div className="mt-4 space-y-2">
        {(action.macros || []).map((macro) => (
          <div key={macro.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-900/15 bg-white/35 p-2">
            <button
              type="button"
              onClick={() => onRollMacro(macro, localVariables, action.name || 'Action', action.description || undefined)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-800/25 bg-amber-100/75 px-3 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-200/70"
            >
              <Dices size={14} /> Roll
            </button>
            <span className="font-bold text-amber-950">{macro.name || 'Unnamed Macro'}</span>
            <code className="min-w-0 flex-1 truncate text-sm text-emerald-800">{macro.formula}</code>
          </div>
        ))}
      </div>
    )}
    {(action.effects || []).length > 0 && (
      <div className="mt-4 space-y-2">
        {(action.effects || []).map((effect, effectIndex) => renderEffectPill(
          effect,
          effectIndex,
          canApplyStatuses,
          onApplyStatus,
          resolveEffectTargetLabel,
          autoStatusEffect,
          onShowAppliedStatuses,
          onPreviewStatus,
          onApplyBarUpdate,
          onApplyItemUpdate,
        ))}
      </div>
    )}
  </div>
);

export const HomebrewLibraryViewer: React.FC<HomebrewLibraryViewerProps> = ({
  category,
  characterId,
  selectedKind,
  selectedEntryId,
  onBack,
}) => {
  const [userId, setUserId] = useState<string | null>(authProvider.getUid());
  const manageAll = useCharacterManager(userId);
  const [character, setCharacterState] = useState<CharacterData | null>(() => getCachedHomebrewCharacter(characterId));
  const [isLoading, setIsLoading] = useState(() => !getCachedHomebrewCharacter(characterId));
  const [error, setError] = useState<string | null>(null);
  const [selectedEntryKey, setSelectedEntryKey] = useState<string | null>(null);
  const [activeFilterId, setActiveFilterId] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [diceSettings, setDiceSettings] = useState<UserDiceSettings>({ macros: [], webhookUrl: '', autoSend: false });
  const [rollPopupResult, setRollPopupResult] = useState<RollResult | null>(null);
  const [barUpdateResult, setBarUpdateResult] = useState<BarUpdateResult | null>(null);
  const [itemUpdateResult, setItemUpdateResult] = useState<ItemUpdateResult | null>(null);
  const [itemUpdateWarning, setItemUpdateWarning] = useState<string | null>(null);
  const [itemUpdateChoiceRequest, setItemUpdateChoiceRequest] = useState<{
    title: string;
    items: ItemUpdateChoice[];
    resolve: (item: ItemUpdateChoice | null) => void;
  } | null>(null);
  const [localInputRequest, setLocalInputRequest] = useState<{ title: string; variables: CharacterLocalVariable[]; resolve: (values: Record<string, number> | null) => void } | null>(null);
  const [localInputDrafts, setLocalInputDrafts] = useState<Record<string, string>>({});
  const [localInputError, setLocalInputError] = useState('');
  const [formulaEditRequest, setFormulaEditRequest] = useState<{
    title: string;
    description?: string;
    value: string;
    placeholder?: string;
    resolve: (value: string | null) => void;
  } | null>(null);
  const [formulaEditDraft, setFormulaEditDraft] = useState('');
  const [formulaEditError, setFormulaEditError] = useState('');
  const [statusPreview, setStatusPreview] = useState<CharacterStatus | null>(null);
  const [appliedStatusList, setAppliedStatusList] = useState<{
    title: string;
    statuses: CharacterStatus[];
  } | null>(null);
  const rollPopupTimeoutRef = useRef<number | null>(null);

  const setCharacter = useCallback((nextCharacter: CharacterData | null) => {
    setCharacterState(nextCharacter);
    setCachedHomebrewCharacter(nextCharacter);
  }, []);

  useEffect(() => authProvider.onAuthChange((state) => setUserId(state.uid)), []);

  useEffect(() => {
    loadUserDiceSettings(userId).then(setDiceSettings);
  }, [userId]);

  const dismissRollPopup = useCallback(() => {
    if (rollPopupTimeoutRef.current) {
      window.clearTimeout(rollPopupTimeoutRef.current);
      rollPopupTimeoutRef.current = null;
    }
    setRollPopupResult(null);
  }, []);

  const showRollPopup = useCallback((result: RollResult) => {
    setRollPopupResult(result);
    if (rollPopupTimeoutRef.current) {
      window.clearTimeout(rollPopupTimeoutRef.current);
    }
    rollPopupTimeoutRef.current = window.setTimeout(() => {
      setRollPopupResult(null);
      rollPopupTimeoutRef.current = null;
    }, 10000);
  }, []);

  const showBarUpdatePopup = useCallback((result: BarUpdateResult) => {
    setBarUpdateResult(result);
    window.setTimeout(() => {
      setBarUpdateResult(current => (current?.timestamp === result.timestamp ? null : current));
    }, 10000);
  }, []);

  const showItemUpdatePopup = useCallback((result: ItemUpdateResult) => {
    setItemUpdateResult(result);
    window.setTimeout(() => {
      setItemUpdateResult(current => (current?.timestamp === result.timestamp ? null : current));
    }, 10000);
  }, []);

  const showItemUpdateWarning = useCallback((message: string) => {
    setItemUpdateWarning(message);
    window.setTimeout(() => {
      setItemUpdateWarning(current => (current === message ? null : current));
    }, 10000);
  }, []);

  useEffect(() => () => {
    if (rollPopupTimeoutRef.current) window.clearTimeout(rollPopupTimeoutRef.current);
  }, []);

  useEffect(() => {
    const cachedCharacter = getCachedHomebrewCharacter(characterId);
    if (cachedCharacter) setCharacter(cachedCharacter);
    setIsLoading(!cachedCharacter);
    setError(null);

    const unsubscribe = subscribeCharacterById(
      characterId,
      userId,
      (loadedCharacter) => {
        if (!loadedCharacter) {
          setCharacter(null);
          setError('This character could not be found, or you do not have access to it.');
        } else {
          setCharacter(loadedCharacter);
          setError(null);
        }
        setIsLoading(false);
      },
      (err) => {
        console.error(err);
        setError('Failed to load this homebrew library.');
        setIsLoading(false);
      },
    );

    return unsubscribe;
  }, [characterId, setCharacter, userId]);

  const meta = categoryMeta[category];

  useEffect(() => {
    setActiveFilterId('all');
    setSearchTerm('');
    setSelectedEntryKey(null);
  }, [category, characterId]);

  const entries = useMemo<LibraryEntry[]>(() => {
    if (!character) return [];

    if (category === 'general-items') {
      return (character.generalItems || []).map((entry) => ({
        kind: 'general-item',
        entry,
        folderLabel: 'General Items',
        folderId: null,
        folderColor: '#9a6a31',
      }));
    }

    if (category === 'inventory') {
      const generalEntries: LibraryEntry[] = (character.generalItems || []).map((entry) => ({
        kind: 'general-item',
        entry,
        folderLabel: 'General Items',
        folderId: null,
        folderColor: '#9a6a31',
      }));
      const inventoryEntries: LibraryEntry[] = (character.inventory || []).map((entry) => {
        const folder = getFolderInfo(entry.folderId, character.inventoryFolders || []);
        return { kind: 'inventory-item', entry, folderLabel: folder.label, folderId: entry.folderId || null, folderColor: folder.color };
      });
      return [...generalEntries, ...inventoryEntries];
    }

    if (category === 'spells') {
      return (character.spells || []).map((entry) => {
        const folder = getFolderInfo(entry.folderId, character.spellFolders || []);
        return { kind: 'spell', entry, folderLabel: folder.label, folderId: entry.folderId || null, folderColor: folder.color };
      });
    }

    return (character.statuses || []).map((entry) => {
      const folder=assignedCategory(statusCategories(character.statusFolders),entry,systemFor(character)?.statusRules);
      return {kind:'status',entry,folderLabel:folder.name,folderId:folder.id===unassignedStatus.id?null:folder.id,folderColor:folder.color,statusAccent:statusColor(entry,folder)};
    });
  }, [category, character]);

  const filterTabs = useMemo<LibraryFilterTab[]>(() => {
    if (!character) return [{ id: 'all', label: 'All', color: meta.accent }];

    const tabs: LibraryFilterTab[] = [{ id: 'all', label: 'All', color: meta.accent }];

    if (category === 'inventory') {
      if ((character.generalItems || []).length > 0) {
        tabs.push({ id: 'general-items', label: 'General Items', color: '#9a6a31' });
      }
      (character.inventoryFolders || [])
        .filter((folder) => !folder.parentId && !folder.hidden)
        .forEach((folder) => tabs.push({ id: `folder:${folder.id}`, label: folder.name || 'Untitled Folder', color: folder.color }));
      if ((character.inventory || []).some((entry) => !entry.folderId)) {
        tabs.push({ id: 'unfoldered', label: 'Unfoldered', color: '#78716c' });
      }
    } else if (category === 'spells') {
      tabs.push({ id: 'unfoldered', label: 'General Spells', color: '#6b21a8' });
      (character.spellFolders || [])
        .filter((folder) => !folder.parentId && !folder.hidden)
        .forEach((folder) => tabs.push({ id: `folder:${folder.id}`, label: folder.name || 'Untitled Folder', color: folder.color }));
    } else if (category === 'statuses') {
      tabs.push({ id: 'unfoldered', label: unassignedStatus.name, color: unassignedStatus.color });
      statusRoots(statusCategories(character.statusFolders))
        .filter((folder) => !folder.parentId && !folder.hidden)
        .forEach((folder) => tabs.push({ id: `folder:${folder.id}`, label: folder.name || 'Untitled Folder', color: folder.color }));
    }

    return tabs;
  }, [category, character, meta.accent]);

  const visibleEntries = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    const folders =
      category === 'inventory'
        ? character?.inventoryFolders || []
        : category === 'spells'
          ? character?.spellFolders || []
          : category === 'statuses'
            ? character?.statusFolders || []
            : [];

    return entries.filter((entry) => {
      if (activeFilterId === 'general-items' && entry.kind !== 'general-item') return false;
      if (activeFilterId === 'unfoldered' && entry.folderId) return false;
      if (activeFilterId.startsWith('folder:')) {
        const folderId = activeFilterId.slice('folder:'.length);
        if (entry.kind === 'general-item' || !isFolderWithin(entry.folderId, folderId, folders)) return false;
      }
      if (normalizedSearch && !getSearchHaystack(entry).includes(normalizedSearch)) return false;
      return true;
    });
  }, [activeFilterId, category, character?.inventoryFolders, character?.spellFolders, character?.statusFolders, entries, searchTerm]);

  const groups = useMemo(() => buildFolderGroups(visibleEntries), [visibleEntries]);

  useEffect(() => {
    setSelectedEntryKey((current) => {
      if (current && visibleEntries.some((entry) => `${entry.kind}:${entry.entry.id}` === current)) return current;
      const first = visibleEntries[0];
      return first ? `${first.kind}:${first.entry.id}` : null;
    });
  }, [visibleEntries]);

  useEffect(() => {
    if (!selectedKind || !selectedEntryId || entries.length === 0) return;
    const entry = entries.find((item) => item.kind === selectedKind && item.entry.id === selectedEntryId);
    if (!entry) return;
    setSelectedEntryKey(`${entry.kind}:${entry.entry.id}`);
    if (entry.kind === 'general-item') {
      setActiveFilterId('general-items');
    } else if (entry.folderId) {
      setActiveFilterId(`folder:${entry.folderId}`);
    } else {
      setActiveFilterId('unfoldered');
    }
    setSearchTerm('');
  }, [entries, selectedEntryId, selectedKind]);

  const selectedEntry = visibleEntries.find((entry) => `${entry.kind}:${entry.entry.id}` === selectedEntryKey) || null;
  const canControlCharacter = !!character && (
    manageAll || !character.userId
    || character.userId === 'guest'
    || (!!userId && (character.userId === userId || (character.controlUserIds || []).includes(userId)))
  );

  const getCharacterContext = useCallback((): Record<string, number> => {
    return buildCharacterFormulaContext(character);
  }, [character]);

  const persistHomebrewCharacter = useCallback(async (
    draftCharacter: CharacterData,
    successMessage = 'Updated.',
    patchKeys: Array<keyof CharacterData>,
  ) => {
    const freshCharacter = await loadCharacterById(draftCharacter.id, userId);
    const baseCharacter = freshCharacter || character || draftCharacter;
    const patch = patchKeys.reduce<Partial<CharacterData>>((nextPatch, key) => {
      return { ...nextPatch, [key]: draftCharacter[key] };
    }, {});
    const nextCharacter = { ...baseCharacter, ...patch, updatedAt: Date.now() };
    setCharacter(nextCharacter);
    const saveResult = await updateCharacterFields(nextCharacter.id, userId, patch);
    if (!saveResult.localSaved && !saveResult.remoteSaved) {
      setActionMessage('Update could not be saved.');
      return;
    }

    if (!(nextCharacter.sendToSpreadsheet ?? true)) {
      setActionMessage(successMessage);
      return;
    }

    const syncResult = await syncCharacterSheet({
      characterId: nextCharacter.id,
      characterName: nextCharacter.name,
      sheetId: DEFAULT_CHARACTER_SYNC_SHEET_ID,
      tabName: DEFAULT_CHARACTER_SYNC_TAB_NAME,
      values: buildCharacterSheetSyncValues(nextCharacter),
    });
    setActionMessage(syncResult.success ? successMessage : `${successMessage} Spreadsheet: ${syncResult.message}`);
  }, [character, setCharacter, userId]);

  const resolveEffectTargetLabel = useCallback((effect: StatusEffect): string => {
    if (!character) return effect.targetLabel || effect.targetId || 'unknown_target';
    if (effect.effectType === 'status') return effect.statusName || effect.targetId || 'Imported status';

    const targetId = effect.targetId || '';
    const mainAttribute = (character.mainAttributes || []).find(attr => attr.id === targetId || `${attr.id}_mod` === targetId);
    if (mainAttribute) {
      return targetId.endsWith('_mod')
        ? `${mainAttribute.name || mainAttribute.id} Modifier (${targetId})`
        : `${mainAttribute.name || mainAttribute.id} (${targetId})`;
    }

    const attribute = [
      ...(character.secondaryAttributes || []),
      ...(character.skills || []),
      ...(character.otherAttributes || []),
      ...(character.resistances || []),
    ].find(attr => attr.id === targetId);
    if (attribute) return `${attribute.name || attribute.id} (${targetId})`;

    const bar = (character.bars || []).find(item => (
      `${item.id}_current` === targetId
      || `${item.id}_max` === targetId
      || `${item.id}_reset` === targetId
    ));
    if (bar) {
      const suffix = targetId.endsWith('_current')
        ? 'Current'
        : getCharacterBarMode(bar) === 'resource'
          ? 'Reset'
          : 'Max';
      return `${bar.name || bar.id} ${suffix} (${targetId})`;
    }

    return targetId || effect.targetLabel || 'unknown_target';
  }, [character]);

  const getSelectedStatusSource = useCallback((effect: StatusEffect, effectIndex: number) => {
    if (!selectedEntry || !effect.statusEntry) return null;
    if (selectedEntry.kind !== 'general-item' && selectedEntry.kind !== 'inventory-item' && selectedEntry.kind !== 'spell' && selectedEntry.kind !== 'status') {
      return null;
    }
    return {
      linkedStatusSourceType: selectedEntry.kind as NonNullable<CharacterStatus['linkedStatusSourceType']>,
      linkedStatusSourceId: selectedEntry.entry.id,
      linkedStatusSourceEffectId: effect.id || `effect_${effectIndex}`,
    };
  }, [selectedEntry]);

  const navigateToLibraryEntry = useCallback((kind: LibraryEntry['kind'], entryId: string) => {
    const nextCategory: HomebrewLibraryCategory =
      kind === 'status'
        ? 'statuses'
        : kind === 'spell'
          ? 'spells'
          : 'inventory';
    window.location.hash = `#homebrew-library/${nextCategory}/${encodeURIComponent(characterId)}/${encodeURIComponent(kind)}/${encodeURIComponent(entryId)}`;
  }, [characterId]);

  const getStatusSourceEntry = useCallback((status: CharacterStatus): LibraryEntry | null => {
    if (!character || !status.linkedStatusSourceType || !status.linkedStatusSourceId) return null;
    if (status.linkedStatusSourceType === 'general-item') {
      const entry = (character.generalItems || []).find(item => item.id === status.linkedStatusSourceId);
      return entry ? { kind: 'general-item', entry, folderLabel: 'General Items', folderId: null, folderColor: '#9a6a31' } : null;
    }
    if (status.linkedStatusSourceType === 'inventory-item') {
      const entry = (character.inventory || []).find(item => item.id === status.linkedStatusSourceId);
      if (!entry) return null;
      const folder = getFolderInfo(entry.folderId, character.inventoryFolders || []);
      return { kind: 'inventory-item', entry, folderLabel: folder.label, folderId: entry.folderId || null, folderColor: folder.color };
    }
    if (status.linkedStatusSourceType === 'spell') {
      const entry = (character.spells || []).find(item => item.id === status.linkedStatusSourceId);
      if (!entry) return null;
      const folder = getFolderInfo(entry.folderId, character.spellFolders || []);
      return { kind: 'spell', entry, folderLabel: folder.label, folderId: entry.folderId || null, folderColor: folder.color };
    }
    const entry = (character.statuses || []).find(item => item.id === status.linkedStatusSourceId);
    if (!entry) return null;
    const folder=assignedCategory(statusCategories(character.statusFolders),entry,systemFor(character)?.statusRules);
      return {kind:'status',entry,folderLabel:folder.name,folderId:folder.id===unassignedStatus.id?null:folder.id,folderColor:folder.color,statusAccent:statusColor(entry,folder)};
  }, [character]);

  const getLocalVariableContext = useCallback((variables?: CharacterLocalVariable[], globalContext: Record<string, number> = {}) => {
    return buildLocalVariableContext(variables, globalContext);
  }, []);

  const requestLocalInputValues = useCallback((
    variables: CharacterLocalVariable[],
    title = 'Input Values',
  ): Promise<Record<string, number> | null> => (
    new Promise((resolve) => {
      setLocalInputDrafts(variables.reduce<Record<string, string>>((drafts, variable) => {
        drafts[variable.id] = '0';
        return drafts;
      }, {}));
      setLocalInputError('');
      setLocalInputRequest({
        title,
        variables,
        resolve: (values) => {
          setLocalInputRequest(null);
          setLocalInputError('');
          resolve(values);
        },
      });
    })
  ), []);

  const getLocalVariableContextWithInputs = useCallback(async (
    variables: CharacterLocalVariable[] | undefined,
    globalContext: Record<string, number>,
    formula: string,
    title = 'Input Values',
  ): Promise<Record<string, number> | null> => {
    const normalizedVariables = variables || [];
    const localContext = getLocalVariableContext(normalizedVariables, globalContext);
    const referencedInputIds = Array.from(new Set(
      Array.from(formula.matchAll(/@@([a-zA-Z0-9_-]+)/g))
        .map(match => match[1])
        .filter(id => normalizedVariables.some(variable => variable.kind === 'input' && variable.id === id))
    ));
    if (referencedInputIds.length === 0) return localContext;

    const inputVariables = referencedInputIds
      .map(inputId => normalizedVariables.find(variable => variable.kind === 'input' && variable.id === inputId))
      .filter((variable): variable is CharacterLocalVariable => !!variable);
    const inputValues = await requestLocalInputValues(inputVariables, title);
    if (!inputValues) return null;
    return { ...localContext, ...inputValues };
  }, [getLocalVariableContext, requestLocalInputValues]);

  const getItemUpdateChoices = useCallback((sourceCharacter: CharacterData, ids: string[]): ItemUpdateChoice[] => {
    const requestedIds = Array.from(new Set(ids.map(id => id.trim()).filter(Boolean)));
    return requestedIds.flatMap<ItemUpdateChoice>((id) => {
      const generalItem = (sourceCharacter.generalItems || []).find(item => item.id === id);
      if (generalItem) {
        return [{
          id,
          name: generalItem.name || id,
          quantity: Number(generalItem.quantity ?? 0),
          kind: 'generalItems' as const,
        }];
      }
      const inventoryItem = (sourceCharacter.inventory || []).find(item => item.id === id);
      if (inventoryItem) {
        return [{
          id,
          name: inventoryItem.name || id,
          quantity: Number(inventoryItem.quantity ?? 0),
          kind: 'inventory' as const,
        }];
      }
      return [{
        id,
        name: id,
        quantity: 0,
        kind: 'missing' as const,
      }];
    });
  }, []);

  const requestItemUpdateChoice = useCallback((title: string, items: ItemUpdateChoice[]): Promise<ItemUpdateChoice | null> => (
    new Promise((resolve) => {
      setItemUpdateChoiceRequest({
        title,
        items,
        resolve: (item) => {
          setItemUpdateChoiceRequest(null);
          resolve(item);
        },
      });
    })
  ), []);

  const executeMacro = useCallback((macro: CharacterDiceMacro, context: Record<string, number>, localContext: Record<string, number>): RollResult => {
    const steps: RollStep[] = [];
    const resolvedParts: string[] = [];
    (macro.formula || '').split(/(\d*d\d+(?:kh|kl)?\d*|@@[a-zA-Z0-9_-]+|@[a-zA-Z0-9_-]+)/gi).forEach((part) => {
      const trimmed = part.trim();
      if (!trimmed) return;
      if (/^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i.test(trimmed)) {
        const dice = rollDice(trimmed);
        steps.push({ label: trimmed, value: dice.sum, detail: dice.rolls.join(', ') });
        resolvedParts.push(String(dice.sum));
        return;
      }
      const localMatch = trimmed.match(/^@@([a-zA-Z0-9_-]+)$/);
      if (localMatch) {
        const value = localContext[localMatch[1]] ?? 0;
        steps.push({ label: `@@${localMatch[1]}`, value });
        resolvedParts.push(String(value));
        return;
      }
      const globalMatch = trimmed.match(/^@([a-zA-Z0-9_-]+)$/);
      if (globalMatch) {
        const value = context[globalMatch[1]] ?? 0;
        steps.push({ label: `@${globalMatch[1]}`, value });
        resolvedParts.push(String(value));
        return;
      }
      resolvedParts.push(trimmed);
    });
    return {
      macroName: macro.name || 'Roll',
      formula: macro.formula || '',
      steps,
      ...evalCharacterRollFormula(resolvedParts.join(' ')),
      timestamp: Date.now(),
    };
  }, []);

  const rollMacro = useCallback(async (macro: CharacterDiceMacro, localVariables?: CharacterLocalVariable[], namePrefix?: string, description?: string) => {
    const context = getCharacterContext();
    const localContext = await getLocalVariableContextWithInputs(
      localVariables,
      context,
      macro.formula || '',
      `${namePrefix || macro.name || 'Roll'} Input Values`,
    );
    if (!localContext) return;
    const result = executeMacro(
      { ...macro, name: namePrefix ? `${namePrefix}: ${macro.name || 'Roll'}` : macro.name },
      context,
      localContext,
    );
    result.description = description || undefined;
    showRollPopup(result);
    if (diceSettings.autoSend) {
      const discordErr = await sendToDiscord(diceSettings.webhookUrl || '', character?.name || characterId, result);
      setActionMessage(discordErr ? `Discord: ${discordErr}` : null);
    }
  }, [character?.name, characterId, diceSettings.autoSend, diceSettings.webhookUrl, executeMacro, getCharacterContext, getLocalVariableContextWithInputs, showRollPopup]);

  const applyBarUpdateEffect = useCallback(async (effect: StatusEffect, localVariables?: CharacterLocalVariable[]) => {
    if (!character || !canControlCharacter || effect.effectType !== 'bar-update' || !effect.targetId) return;
    const baseCharacter = await loadCharacterById(character.id, userId) || character;
    const context = buildCharacterFormulaContext(baseCharacter);
    const localContext = await getLocalVariableContextWithInputs(
      localVariables,
      context,
      effect.value || '0',
      'Bar Update Input Values',
    );
    if (!localContext) return;
    const delta = evalCharacterFormula(effect.value || '0', context, localContext);
    if (!Number.isFinite(delta)) {
      setActionMessage('Bar update formula did not return a valid number.');
      return;
    }

    const targetBar = (baseCharacter.bars || []).find(bar => bar.id === effect.targetId);
    if (!targetBar) {
      setActionMessage('Target bar could not be found.');
      return;
    }

    const previousValue = evalCharacterFormula(targetBar.currentValue || '0', context);
    const unclampedNext = previousValue + delta;
    const max = getCharacterBarMode(targetBar) === 'resource' ? 0 : evalCharacterFormula(targetBar.maxValue || '0', context);
    const shouldClamp = !(effect.canOverflow ?? false);
    const nextValue = getCharacterBarMode(targetBar) === 'resource' || !shouldClamp || !Number.isFinite(max) || max <= 0
      ? unclampedNext
      : Math.min(unclampedNext, max);
    const roundedNextValue = Math.round(nextValue * 100) / 100;

    const nextBars = (baseCharacter.bars || []).map(bar => (
      bar.id === targetBar.id ? { ...bar, currentValue: `${roundedNextValue}` } : bar
    ));
    const nextCharacter = { ...baseCharacter, bars: nextBars, updatedAt: Date.now() };
    setCharacter(nextCharacter);
    const saveResult = await updateCharacterFields(nextCharacter.id, userId, { bars: nextBars });
    if (!saveResult.localSaved && !saveResult.remoteSaved) {
      setActionMessage('Bar update could not be saved.');
      return;
    }
    showBarUpdatePopup({
      barId: targetBar.id,
      barName: targetBar.name || targetBar.id,
      formula: effect.value || '0',
      delta: Math.round(delta * 100) / 100,
      previousValue: Math.round(previousValue * 100) / 100,
      nextValue: roundedNextValue,
      timestamp: Date.now(),
    });
  }, [canControlCharacter, character, getLocalVariableContextWithInputs, setCharacter, showBarUpdatePopup, userId]);

  const applyItemUpdateEffect = useCallback(async (effect: StatusEffect, localVariables?: CharacterLocalVariable[]) => {
    if (!character || effect.effectType !== 'item-update') return;
    if (!canControlCharacter) {
      setActionMessage('Control access is required for Item Update.');
      return;
    }
    const baseCharacter = await loadCharacterById(character.id, userId) || character;
    const context = buildCharacterFormulaContext(baseCharacter);
    const localContext = await getLocalVariableContextWithInputs(
      localVariables,
      context,
      effect.value || '0',
      'Item Update Input Values',
    );
    if (!localContext) return;

    const delta = evalCharacterFormula(effect.value || '0', context, localContext);
    if (!Number.isFinite(delta)) {
      setActionMessage('Item update formula did not return a valid number.');
      return;
    }

    const ids = parseItemUpdateIds(effect);
    if (ids.length === 0) {
      setActionMessage('Item Update has no item IDs.');
      return;
    }
    const choices = getItemUpdateChoices(baseCharacter, ids);
    const availableChoices = choices.filter(choice => choice.kind !== 'missing');
    if (!effect.itemUpdateArrayMode && availableChoices.length === 0) {
      setActionMessage('Target item could not be found.');
      return;
    }

    const selectedItem = effect.itemUpdateArrayMode
      ? await requestItemUpdateChoice('Choose Item To Update', choices)
      : availableChoices[0];
    if (!selectedItem) return;
    if (selectedItem.kind === 'missing') {
      setActionMessage('Selected item could not be found.');
      return;
    }

    const roundedDelta = Math.round(delta * 100) / 100;
    const nextQuantity = Math.round((selectedItem.quantity + roundedDelta) * 100) / 100;
    let nextCharacter: CharacterData;
    let saveResult: Awaited<ReturnType<typeof updateCharacterFields>>;
    if (selectedItem.kind === 'generalItems') {
      const nextGeneralItems = (baseCharacter.generalItems || []).map(item => (
        item.id === selectedItem.id ? { ...item, quantity: nextQuantity } : item
      ));
      nextCharacter = { ...baseCharacter, generalItems: nextGeneralItems, updatedAt: Date.now() };
      setCharacter(nextCharacter);
      saveResult = await updateCharacterFields(nextCharacter.id, userId, { generalItems: nextGeneralItems });
    } else {
      const nextInventory = (baseCharacter.inventory || []).map(item => (
        item.id === selectedItem.id ? { ...item, quantity: nextQuantity } : item
      ));
      nextCharacter = { ...baseCharacter, inventory: nextInventory, updatedAt: Date.now() };
      setCharacter(nextCharacter);
      saveResult = await updateCharacterFields(nextCharacter.id, userId, { inventory: nextInventory });
    }

    if (!saveResult.localSaved && !saveResult.remoteSaved) {
      setActionMessage('Item update could not be saved.');
      return;
    }

    if (nextCharacter.sendToSpreadsheet ?? true) {
      const syncResult = await syncCharacterSheet({
        characterId: nextCharacter.id,
        characterName: nextCharacter.name,
        sheetId: DEFAULT_CHARACTER_SYNC_SHEET_ID,
        tabName: DEFAULT_CHARACTER_SYNC_TAB_NAME,
        values: buildCharacterSheetSyncValues(nextCharacter),
      });
      if (!syncResult.success) {
        setActionMessage(`Item updated. Spreadsheet: ${syncResult.message}`);
      }
    }

    showItemUpdatePopup({
      itemId: selectedItem.id,
      itemName: selectedItem.name,
      formula: effect.value || '0',
      delta: roundedDelta,
      previousQuantity: selectedItem.quantity,
      nextQuantity,
      timestamp: Date.now(),
    });
    if (nextQuantity < 0) {
      showItemUpdateWarning("Eşyanın quantity'si 0'ın altına düştü");
    }
  }, [
    canControlCharacter,
    character,
    getItemUpdateChoices,
    getLocalVariableContextWithInputs,
    requestItemUpdateChoice,
    setCharacter,
    showItemUpdatePopup,
    showItemUpdateWarning,
    userId,
  ]);

  const undoBarUpdate = useCallback(async (result: BarUpdateResult) => {
    if (!character || !canControlCharacter) return;
    const baseCharacter = await loadCharacterById(character.id, userId) || character;
    const nextBars = (baseCharacter.bars || []).map(bar => (
      bar.id === result.barId ? { ...bar, currentValue: `${result.previousValue}` } : bar
    ));
    const nextCharacter = { ...baseCharacter, bars: nextBars, updatedAt: Date.now() };
    setCharacter(nextCharacter);
    const saveResult = await updateCharacterFields(nextCharacter.id, userId, { bars: nextBars });
    setBarUpdateResult(null);
    setActionMessage(saveResult.localSaved || saveResult.remoteSaved ? `${result.barName} restored.` : 'Bar update could not be restored.');
  }, [canControlCharacter, character, setCharacter, userId]);

  const applyStatusEffect = useCallback(async (
    effect: StatusEffect,
    source?: Pick<CharacterStatus, 'linkedStatusSourceType' | 'linkedStatusSourceId' | 'linkedStatusSourceEffectId'> | null,
  ) => {
    if (!character || !canControlCharacter || effect.effectType !== 'status' || !effect.statusEntry) return;
    const baseCharacter = await loadCharacterById(character.id, userId) || character;
    const newStatus: CharacterStatus = {
      id: `st_${uid()}`,
      name: effect.statusEntry.name || effect.statusName || 'Imported Status',
      duration: effect.statusEntry.duration || '',
      durationType: effect.statusEntry.durationType || 'custom',
      durationEndBehavior: effect.statusEntry.durationEndBehavior || 'delete',
      maxDuration: effect.statusEntry.maxDuration || '',
      replenishTrigger: effect.statusEntry.replenishTrigger || 'custom',
      replenishAmount: effect.statusEntry.replenishAmount || '',
      description: effect.statusEntry.description || '',
      effects: effect.statusEntry.effects || [],
      actions: effect.statusEntry.actions || [],
      localVariables: effect.statusEntry.localVariables || [],
      scripts: effect.statusEntry.scripts || [],
      active: true,
      color:effect.statusEntry.color,customColor:effect.statusEntry.customColor,
      hidden: false,
      folderId: effect.statusFolderId || null,
      ...(source || {}),
    };
    const nextCharacter = { ...baseCharacter, statuses: [...(baseCharacter.statuses || []), newStatus] };
    await persistHomebrewCharacter(nextCharacter, 'Status applied to character.', ['statuses']);
  }, [canControlCharacter, character, persistHomebrewCharacter, userId]);

  const submitLocalInputs = () => {
    if (!localInputRequest) return;
    const values: Record<string, number> = {};
    for (const variable of localInputRequest.variables) {
      const rawValue = localInputDrafts[variable.id] ?? '';
      const parsed = Number(rawValue.trim().replace(',', '.'));
      if (!Number.isFinite(parsed)) {
        setLocalInputError(`${variable.description || variable.id} needs a valid number.`);
        return;
      }
      values[variable.id] = parsed;
    }
    localInputRequest.resolve(values);
  };

  const requestFormulaEdit = useCallback((
    title: string,
    value: string,
    description?: string,
    placeholder = 'Formula or value',
  ): Promise<string | null> => (
    new Promise((resolve) => {
      setFormulaEditDraft(value);
      setFormulaEditError('');
      setFormulaEditRequest({
        title,
        description,
        value,
        placeholder,
        resolve: (nextValue) => {
          setFormulaEditRequest(null);
          setFormulaEditError('');
          resolve(nextValue);
        },
      });
    })
  ), []);

  const updateSelectedEntry = useCallback(async (
    updater: <T extends LibraryEntry['entry']>(entry: T) => T,
  ) => {
    if (!character || !selectedEntry) return;
    const baseCharacter = await loadCharacterById(character.id, userId) || character;

    const replaceEntry = <T extends LibraryEntry['entry']>(items: T[] | undefined) => (
      (items || []).map(item => (item.id === selectedEntry.entry.id ? updater(item) : item))
    );

    const nextCharacter: CharacterData =
      selectedEntry.kind === 'general-item'
        ? { ...baseCharacter, generalItems: replaceEntry(baseCharacter.generalItems) }
        : selectedEntry.kind === 'inventory-item'
          ? { ...baseCharacter, inventory: replaceEntry(baseCharacter.inventory) }
          : selectedEntry.kind === 'spell'
            ? { ...baseCharacter, spells: replaceEntry(baseCharacter.spells) }
            : { ...baseCharacter, statuses: replaceEntry(baseCharacter.statuses) };

    await persistHomebrewCharacter(
      nextCharacter,
      'Updated.',
      selectedEntry.kind === 'general-item'
        ? ['generalItems']
        : selectedEntry.kind === 'inventory-item'
          ? ['inventory']
          : selectedEntry.kind === 'spell'
            ? ['spells']
            : ['statuses'],
    );
  }, [character, persistHomebrewCharacter, selectedEntry, userId]);

  const editLocalVariableValue = useCallback(async (variable: CharacterLocalVariable) => {
    const nextValue = await requestFormulaEdit(
      variable.description || variable.id,
      variable.value || '',
      `Edit @@${variable.id}. The current formula/value is shown below.`,
      'Formula or value',
    );
    if (nextValue === null) return;
    await updateSelectedEntry((entry) => ({
      ...entry,
      localVariables: (entry.localVariables || []).map(item => (
        item.id === variable.id ? { ...item, value: nextValue } : item
      )),
    }));
  }, [requestFormulaEdit, updateSelectedEntry]);

  const editActionUsage = useCallback(async (action: CharacterAction) => {
    const nextValue = await requestFormulaEdit(
      `${action.name || 'Action'} Uses`,
      action.usageRemaining || '',
      `Edit remaining uses. Max: ${action.maxUsage || 'none'}${action.replenishTrigger ? `, replenish: ${action.replenishTrigger}${action.replenishAmount ? ` +${action.replenishAmount}` : ''}` : ''}.`,
      'Remaining uses',
    );
    if (nextValue === null) return;
    await updateSelectedEntry((entry) => ({
      ...entry,
      actions: (entry.actions || []).map(item => (
        item.id === action.id ? { ...item, usageRemaining: nextValue } : item
      )),
    }));
  }, [requestFormulaEdit, updateSelectedEntry]);

  const editItemQuantity = useCallback(async () => {
    if (!selectedEntry || (selectedEntry.kind !== 'general-item' && selectedEntry.kind !== 'inventory-item')) return;
    const item = selectedEntry.entry as CharacterGeneralItem | CharacterInventoryItem;
    const nextValue = await requestFormulaEdit(
      `${item.name || 'Item'} Quantity`,
      String(item.quantity ?? 1),
      'Edit this item quantity. Use a whole number.',
      'Quantity',
    );
    if (nextValue === null) return;
    const parsed = Math.max(0, Math.floor(Number(nextValue.trim().replace(',', '.'))));
    if (!Number.isFinite(parsed)) {
      setActionMessage('Quantity needs a valid number.');
      return;
    }
    await updateSelectedEntry((entry) => ({ ...entry, quantity: parsed }));
  }, [requestFormulaEdit, selectedEntry, updateSelectedEntry]);

  const toggleSelectedStatusActive = useCallback(async () => {
    if (!selectedEntry || selectedEntry.kind !== 'status') return;
    await updateSelectedEntry((entry) => ({ ...entry, active: 'active' in entry && entry.active === false }));
  }, [selectedEntry, updateSelectedEntry]);

  const toggleSelectedItemEquipped = useCallback(async () => {
    if (!selectedEntry || (selectedEntry.kind !== 'general-item' && selectedEntry.kind !== 'inventory-item')) return;
    await updateSelectedEntry((entry) => {
      const equipped = !('equipped' in entry && entry.equipped);
      return { ...entry, equipped, status: equipped ? 'equipped' : 'unequipped' };
    });
  }, [selectedEntry, updateSelectedEntry]);

  const deleteSelectedEntry = useCallback(async () => {
    if (!character || !selectedEntry || !canControlCharacter) return;
    const baseCharacter = await loadCharacterById(character.id, userId) || character;
    const sourceType = selectedEntry.kind as NonNullable<CharacterStatus['linkedStatusSourceType']>;
    const sourceId = selectedEntry.entry.id;
    const withoutLinkedStatuses = (baseCharacter.statuses || []).filter(status => (
      !(status.linkedStatusSourceType === sourceType && status.linkedStatusSourceId === sourceId)
    ));
    const nextCharacter: CharacterData =
      selectedEntry.kind === 'general-item'
        ? {
          ...baseCharacter,
          generalItems: (baseCharacter.generalItems || []).filter(item => item.id !== sourceId),
          statuses: withoutLinkedStatuses,
        }
        : selectedEntry.kind === 'inventory-item'
          ? {
            ...baseCharacter,
            inventory: (baseCharacter.inventory || []).filter(item => item.id !== sourceId),
            statuses: withoutLinkedStatuses,
          }
          : selectedEntry.kind === 'spell'
            ? {
              ...baseCharacter,
              spells: (baseCharacter.spells || []).filter(item => item.id !== sourceId),
              statuses: withoutLinkedStatuses,
            }
            : {
              ...baseCharacter,
              statuses: withoutLinkedStatuses.filter(status => status.id !== sourceId),
            };

    setSelectedEntryKey(null);
    await persistHomebrewCharacter(
      nextCharacter,
      'Deleted.',
      selectedEntry.kind === 'general-item'
        ? ['generalItems', 'statuses']
        : selectedEntry.kind === 'inventory-item'
          ? ['inventory', 'statuses']
          : selectedEntry.kind === 'spell'
            ? ['spells', 'statuses']
            : ['statuses'],
    );
  }, [canControlCharacter, character, persistHomebrewCharacter, selectedEntry, userId]);

  const buildStatusFromEffect = useCallback((effect: StatusEffect): CharacterStatus | null => {
    if (effect.effectType !== 'status' || !effect.statusEntry) return null;
    return {
      id: effect.statusEntry.id || `status_export_${uid()}`,
      name: effect.statusEntry.name || effect.statusName || 'Imported Status',
      duration: effect.statusEntry.duration || '',
      durationType: effect.statusEntry.durationType || 'custom',
      durationEndBehavior: effect.statusEntry.durationEndBehavior || 'delete',
      maxDuration: effect.statusEntry.maxDuration || '',
      replenishTrigger: effect.statusEntry.replenishTrigger || 'custom',
      replenishAmount: effect.statusEntry.replenishAmount || '',
      description: effect.statusEntry.description || '',
      effects: effect.statusEntry.effects || [],
      actions: effect.statusEntry.actions || [],
      localVariables: effect.statusEntry.localVariables || [],
      scripts: effect.statusEntry.scripts || [],
      active: effect.statusEntry.active ?? true,
      color:effect.statusEntry.color,customColor:effect.statusEntry.customColor,
      hidden: effect.statusEntry.hidden ?? false,
      folderId: effect.statusFolderId || null,
    };
  }, []);

  const buildStatusExportPayload = useCallback((status: CharacterStatus): StatusExportPayload => ({
    schema: 'inoraxium-character-entry',
    version: 1,
    kind: 'status',
    exportedAt: new Date().toISOString(),
    sourceCharacterName: character?.name || undefined,
    folderName: null,
    entry: status,
  }), [character?.name]);

  const safeExportFileName = (name: string, suffix: string) => (
    `${(name || 'entry').trim().toLowerCase().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'entry'}-${suffix}.json`
  );

  const previewStatusEffect = useCallback((effect: StatusEffect) => {
    const status = buildStatusFromEffect(effect);
    if (status) setStatusPreview(status);
  }, [buildStatusFromEffect]);

  const showAppliedStatusesForEffect = useCallback((effect: StatusEffect, effectIndex: number) => {
    if (!character) return;
    const source = getSelectedStatusSource(effect, effectIndex);
    if (!source) return;
    const statuses = (character.statuses || []).filter(status => (
      status.linkedStatusSourceType === source.linkedStatusSourceType
      && status.linkedStatusSourceId === source.linkedStatusSourceId
      && status.linkedStatusSourceEffectId === source.linkedStatusSourceEffectId
    ));
    setAppliedStatusList({
      title: effect.statusName || effect.statusEntry?.name || 'Applied Statuses',
      statuses,
    });
  }, [character, getSelectedStatusSource]);

  const renderCard = (entry: LibraryEntry) => {
    const thumbUrl = getEntryThumbUrl(entry.entry);
    const accentColor = getEntryAccentColor(entry);
    const isSelected = selectedEntryKey === `${entry.kind}:${entry.entry.id}`;
    const isItem = entry.kind === 'general-item' || entry.kind === 'inventory-item';
    const isSpell = entry.kind === 'spell';
    const isStatus = entry.kind === 'status';

    return (
      <button
        key={`${entry.kind}-${entry.entry.id}`}
        onClick={() => setSelectedEntryKey(`${entry.kind}:${entry.entry.id}`)}
        className={`rounded-xl border px-3 py-3 text-left shadow-sm transition-all cursor-pointer ${
          isSelected
            ? 'bg-amber-100/80 ring-2 ring-amber-700/15'
            : 'bg-white/55 hover:bg-white/75'
        }`}
        style={{
          borderColor: `${accentColor}80`,
          boxShadow: isSelected
            ? `0 0 0 1px ${accentColor}55 inset, 0 12px 24px rgba(68,38,17,0.12)`
            : `0 0 0 1px ${accentColor}18 inset, 0 8px 18px rgba(68,38,17,0.08)`,
          backgroundImage: `linear-gradient(90deg, ${accentColor}16, transparent 42%)`,
        }}
      >
        <div className="grid grid-cols-[52px_1fr] gap-3">
          <div
            className="grid h-[52px] w-[52px] place-items-center overflow-hidden rounded-lg border bg-amber-100/45"
            style={{ borderColor: `${accentColor}55`, color: accentColor }}
          >
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={getEntryName(entry)}
                className="h-full w-full object-cover"
                onError={(event) => {
                  const fallbackUrl = getEntryImageUrl(entry.entry);
                  if (fallbackUrl && event.currentTarget.src !== fallbackUrl) {
                    event.currentTarget.src = fallbackUrl;
                  }
                }}
              />
            ) : (
              <ImageIcon size={18} />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-2">
              <h3 className="truncate text-lg font-bold text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>
                {getEntryName(entry)}
              </h3>
              {isItem && (
                <span
                  className="shrink-0 rounded-full border bg-amber-100/70 px-2 py-1 text-[11px] uppercase tracking-[0.18em]"
                  style={{ borderColor: `${accentColor}40`, color: accentColor }}
                >
                  x{(entry.entry as CharacterGeneralItem | CharacterInventoryItem).quantity}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-sm text-stone-700">
              {isItem && <span style={{ color: accentColor }}>{(entry.entry as CharacterGeneralItem | CharacterInventoryItem).rarity || 'common'}</span>}
              {entry.kind === 'inventory-item' && (entry.entry as CharacterInventoryItem).equipped ? <span className="text-amber-900">Equipped</span> : null}
              {isSpell && <span>{(entry.entry as CharacterSpell).level || 'Level ?'}</span>}
              {isStatus && <span>{formatStatusDuration(entry.entry as CharacterStatus)}</span>}
            </div>
          </div>
        </div>
      </button>
    );
  };

  const renderDetail = () => {
    if (!selectedEntry) {
      return (
        <aside className={`${sectionClass} sticky top-6 h-fit text-center text-stone-600`}>
          Select something from the left to preview it here.
        </aside>
      );
    }

    const entry = selectedEntry.entry;
    const imageUrl = getEntryImageUrl(entry);
    const thumbUrl = getEntryThumbUrl(entry);
    const statusSourceEntry = selectedEntry.kind === 'status' ? getStatusSourceEntry(entry as CharacterStatus) : null;
    const autoStatusEffects = selectedEntry.kind === 'general-item' || selectedEntry.kind === 'inventory-item' || selectedEntry.kind === 'status';
    const isControlledItem = selectedEntry.kind === 'general-item' || selectedEntry.kind === 'inventory-item';
    const isControlledStatus = selectedEntry.kind === 'status';
    const hasEntryControls = isControlledItem || isControlledStatus;
    const isEntryEnabled = isControlledStatus
      ? (entry as CharacterStatus).active !== false
      : isControlledItem
        ? !!(entry as CharacterGeneralItem | CharacterInventoryItem).equipped
        : false;

    return (
      <aside className={`${sectionClass} sticky top-6 h-fit max-h-[calc(100vh-3rem)] overflow-y-auto`}>
        {(
          <div className="mb-5 flex flex-wrap items-center gap-3">
            {hasEntryControls && <>
            <button
              type="button"
              onClick={() => {
                if (!canControlCharacter) return;
                if (isControlledStatus) void toggleSelectedStatusActive();
                if (isControlledItem) void toggleSelectedItemEquipped();
              }}
              disabled={!canControlCharacter}
              className={`inline-grid h-10 w-10 place-items-center rounded-lg border text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                isEntryEnabled
                  ? 'border-emerald-500/45 bg-emerald-600 hover:bg-emerald-500'
                  : 'border-amber-500/45 bg-amber-500 hover:bg-amber-400'
              }`}
              title={
                isControlledStatus
                  ? isEntryEnabled ? 'Deactivate status' : 'Activate status'
                  : isEntryEnabled ? 'Unequip item' : 'Equip item'
              }
            >
              {isControlledStatus ? <Power size={18} /> : <PackageCheck size={18} />}
            </button>
            <button
              type="button"
              onClick={() => void deleteSelectedEntry()}
              disabled={!canControlCharacter}
              className="order-last ml-auto inline-grid h-10 w-10 place-items-center rounded-lg border border-rose-500/45 bg-rose-700 text-white shadow-sm transition hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              title={isControlledStatus ? 'Delete status' : 'Delete item'}
            >
              <Trash2 size={18} />
            </button>
            </>}
            {character && <HomebrewObjectTools key={`${character.id}:${entry.id}`} character={character} entry={entry} kind={selectedEntry.kind} userId={userId} canControl={canControlCharacter} onUpdated={setCharacter} />}
          </div>
        )}
        {thumbUrl && (
          <a href={imageUrl || thumbUrl} target="_blank" rel="noreferrer" className="mb-5 block overflow-hidden rounded-2xl border border-amber-900/20 bg-amber-100/45">
            <img
              src={thumbUrl}
              alt={getEntryName(selectedEntry)}
              className="max-h-[460px] w-full object-cover"
              onError={(event) => {
                if (imageUrl && event.currentTarget.src !== imageUrl) {
                  event.currentTarget.src = imageUrl;
                }
              }}
            />
          </a>
        )}

        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-amber-900/20 bg-amber-100/60 px-3 py-1 text-xs uppercase tracking-[0.24em] text-amber-950">
          {selectedEntry.kind.replace('-', ' ')}
        </div>
        <div className="mt-1 flex items-start gap-3">
          <h2 className="min-w-0 flex-1 text-4xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>
            {getEntryName(selectedEntry)}
          </h2>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(entry.id)
                .then(() => setActionMessage(`Copied ID: ${entry.id}`))
                .catch(() => setActionMessage('Clipboard access was blocked.'));
            }}
            className="mt-1 inline-grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-amber-900/20 bg-white/55 text-amber-950 transition hover:bg-amber-100/75"
            title={`Copy ID: ${entry.id}`}
          >
            <Copy size={16} />
          </button>
        </div>
        {statusSourceEntry && (
          <button
            type="button"
            onClick={() => navigateToLibraryEntry(statusSourceEntry.kind, statusSourceEntry.entry.id)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-cyan-800/25 bg-cyan-100/60 px-4 py-2 text-sm font-bold text-cyan-950 transition hover:bg-cyan-200/70"
          >
            Go to source
          </button>
        )}

        {'description' in entry && entry.description ? (
          <p className="mt-4 whitespace-pre-wrap rounded-xl border border-amber-900/15 bg-white/35 p-4 text-[16px] leading-8 text-stone-800">
            {entry.description}
          </p>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-amber-900/15 bg-white/25 p-4 text-stone-600">
            No description has been written for this entry yet.
          </p>
        )}

        <section className="mt-5 rounded-xl border border-amber-900/15 bg-black/5 p-4">
          <h3 className="mb-3 text-xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>Details</h3>
          <div className="space-y-2 text-[15px] leading-7 text-stone-800">
            <div><span className="font-bold text-amber-950">Folder:</span> {selectedEntry.folderLabel}</div>
            {'quantity' in entry && (
              <div>
                <span className="font-bold text-amber-950">Quantity:</span>{' '}
                <button
                  type="button"
                  onClick={() => void editItemQuantity()}
                  disabled={!canControlCharacter || !isControlledItem}
                  className="rounded-lg border border-amber-900/15 bg-white/50 px-2 py-0.5 font-mono text-sm text-emerald-800 transition hover:border-amber-700/35 hover:bg-amber-100/70 disabled:cursor-default disabled:border-transparent disabled:bg-transparent disabled:text-stone-800"
                  title={canControlCharacter ? 'Edit quantity' : 'Control access is required'}
                >
                  {entry.quantity}
                </button>
              </div>
            )}
            {'status' in entry && entry.status && <div><span className="font-bold text-amber-950">Status:</span> {entry.status}</div>}
            {'rarity' in entry && entry.rarity && <div><span className="font-bold text-amber-950">Rarity:</span> {entry.rarity}</div>}
            {'equipped' in entry && <div><span className="font-bold text-amber-950">Equipped:</span> {entry.equipped ? 'Yes' : 'No'}</div>}
            {'level' in entry && <div><span className="font-bold text-amber-950">Level:</span> {entry.level || '—'}</div>}
            {'magicSchool' in entry && <div><span className="font-bold text-amber-950">Magic School:</span> {entry.magicSchool || '—'}</div>}
            {'resourceCost' in entry && <div><span className="font-bold text-amber-950">Cost:</span> {entry.resourceCost || '—'}</div>}
            {'usageRemaining' in entry && (
              <div><span className="font-bold text-amber-950">Usage:</span> {entry.usageRemaining || '—'}{'totalUsage' in entry ? ` / ${entry.totalUsage || '—'}` : ''}</div>
            )}
            {'replenishTrigger' in entry && entry.replenishTrigger && <div><span className="font-bold text-amber-950">Replenish On:</span> {entry.replenishTrigger}</div>}
            {'replenishAmount' in entry && entry.replenishAmount && <div><span className="font-bold text-amber-950">Replenish Value:</span> {entry.replenishAmount}</div>}
            {'duration' in entry && <div><span className="font-bold text-amber-950">Duration:</span> {formatStatusDuration(entry)}</div>}
            {'maxDuration' in entry && entry.maxDuration && <div><span className="font-bold text-amber-950">Max Duration:</span> {entry.maxDuration}</div>}
            {'durationEndBehavior' in entry && entry.durationEndBehavior && <div><span className="font-bold text-amber-950">When Duration Ends:</span> {entry.durationEndBehavior}</div>}
            {'active' in entry && <div><span className="font-bold text-amber-950">Active:</span> {entry.active === false ? 'No' : 'Yes'}</div>}
            {'hidden' in entry && <div><span className="font-bold text-amber-950">Hidden:</span> {entry.hidden ? 'Yes' : 'No'}</div>}
          </div>
        </section>

        {'localVariables' in entry && (entry.localVariables || []).length > 0 && (
          <section className="mt-5">
            <h3 className="mb-3 text-xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>Local Variables</h3>
            <div className="space-y-2">
              {(entry.localVariables || []).map((variable) => (
                <button
                  key={variable.id}
                  type="button"
                  onClick={() => void editLocalVariableValue(variable)}
                  disabled={!canControlCharacter}
                  className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 rounded-xl border border-cyan-900/15 bg-cyan-50/45 p-3 text-left transition hover:border-cyan-700/30 hover:bg-cyan-100/55 disabled:cursor-not-allowed disabled:opacity-70"
                  title={canControlCharacter ? 'Edit local value' : 'Control access is required'}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-cyan-950">{variable.description || variable.id}</div>
                    <div className="truncate font-mono text-xs text-stone-600">@@{variable.id}</div>
                    <div className="mt-1 text-[11px] uppercase tracking-[0.16em] text-stone-500">
                      {variable.kind || 'variable'}
                      {variable.replenishTrigger ? ` / replenish ${variable.replenishTrigger}` : ''}
                      {variable.replenishMode ? ` / ${variable.replenishMode}` : ''}
                      {variable.replenishAmount ? ` ${variable.replenishAmount}` : ''}
                    </div>
                  </div>
                  <code className="min-w-0 self-center truncate rounded-lg border border-cyan-900/10 bg-white/55 px-3 py-2 text-sm text-emerald-800">
                    {variable.value || '0'}
                  </code>
                </button>
              ))}
            </div>
          </section>
        )}

        {'actions' in entry && (entry.actions || []).length > 0 && (
          <section className="mt-5">
            <h3 className="mb-3 text-xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>Actions</h3>
            <div className="space-y-3">
              {(entry.actions || []).map(action => renderActionBlock(
                action,
                'localVariables' in entry ? entry.localVariables : undefined,
                canControlCharacter,
                rollMacro,
                (effect, effectIndex) => void applyStatusEffect(effect, getSelectedStatusSource(effect, effectIndex)),
                editActionUsage,
                resolveEffectTargetLabel,
                false,
                showAppliedStatusesForEffect,
                previewStatusEffect,
                (effect) => void applyBarUpdateEffect(effect, 'localVariables' in entry ? entry.localVariables : undefined),
                (effect) => void applyItemUpdateEffect(effect, 'localVariables' in entry ? entry.localVariables : undefined),
              ))}
            </div>
          </section>
        )}

        {'effects' in entry && (entry.effects || []).length > 0 && (
          <section className="mt-5">
            <h3 className="mb-3 text-xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>Effects</h3>
            <div className="space-y-2">
              {(entry.effects || []).map((effect, index) => renderEffectPill(
                effect,
                index,
                canControlCharacter,
                (entryEffect, effectIndex) => void applyStatusEffect(entryEffect, getSelectedStatusSource(entryEffect, effectIndex)),
                resolveEffectTargetLabel,
                autoStatusEffects,
                showAppliedStatusesForEffect,
                previewStatusEffect,
                (effect) => void applyBarUpdateEffect(effect, 'localVariables' in entry ? entry.localVariables : undefined),
                (effect) => void applyItemUpdateEffect(effect, 'localVariables' in entry ? entry.localVariables : undefined),
              ))}
            </div>
          </section>
        )}

        {'macros' in entry && (entry.macros || []).length > 0 && (
          <section className="mt-5">
            <h3 className="mb-3 text-xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>Macros</h3>
            <div className="space-y-3">
              {(entry.macros || []).map((macro) => (
                <div key={macro.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-900/15 bg-black/5 p-3">
                  <button
                    type="button"
                    onClick={() => rollMacro(
                      macro,
                      'localVariables' in entry ? entry.localVariables : undefined,
                      getEntryName(selectedEntry),
                      'description' in entry ? entry.description : undefined,
                    )}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-800/25 bg-amber-100/75 px-3 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-200/70"
                  >
                    <Dices size={14} /> Roll
                  </button>
                  <div className="font-bold text-amber-950">{macro.name || 'Unnamed Macro'}</div>
                  <code className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm text-emerald-800">{macro.formula}</code>
                </div>
              ))}
            </div>
          </section>
        )}
      </aside>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#efe2bd] py-6 pl-4 pr-24 text-stone-900 xl:pl-6" style={parchmentBackground}>
      <QuickTools character={character} canControl={canControlCharacter} userId={userId} onCharacterUpdated={setCharacter} />
      {rollPopupResult && (
        <button
          type="button"
          onClick={dismissRollPopup}
          className="fixed bottom-5 right-5 z-[9999] w-[min(360px,calc(100vw-2.5rem))] overflow-hidden rounded-xl border border-amber-500/60 bg-stone-950/95 text-left shadow-[0_18px_55px_rgba(0,0,0,0.55)] ring-1 ring-amber-200/10 backdrop-blur transition hover:border-amber-300"
        >
          <div className="flex items-center justify-between gap-3 border-b border-amber-800/30 bg-amber-900/25 px-4 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <Dices size={17} className="shrink-0 text-amber-300" />
              <span className="truncate text-sm font-bold text-amber-100" style={{ fontFamily: "'Cinzel', serif" }}>
                {rollPopupResult.macroName || 'Roll Result'}
              </span>
            </div>
            <span className={`shrink-0 text-3xl font-black ${rollPopupResult.outcome === 'failure' ? 'text-rose-300' : 'text-amber-300'}`} style={{ fontFamily: "'Cinzel', serif" }}>
              {rollPopupResult.outcome ? (rollPopupResult.outcome === 'success' ? 'Success' : 'Failure') : rollPopupResult.total}
            </span>
          </div>
          <div className="space-y-2 px-4 py-3">
            <code className="block truncate rounded border border-stone-700/60 bg-black/35 px-2 py-1 text-xs text-stone-300">
              {rollPopupResult.formula}
            </code>
            {rollPopupResult.outcome && (
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-stone-300">
                Roll {rollPopupResult.rollTotal} vs DC {rollPopupResult.dc}
              </p>
            )}
            {rollPopupResult.description && (
              <p className="line-clamp-2 text-sm italic text-stone-300">{rollPopupResult.description}</p>
            )}
            <div className="space-y-1">
              {rollPopupResult.steps.slice(0, 3).map((step, index) => (
                <div key={`${rollPopupResult.timestamp}-${index}`} className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate text-stone-400">{step.label}</span>
                  <span className="font-mono font-bold text-amber-200">{step.value}</span>
                </div>
              ))}
            </div>
          </div>
        </button>
      )}
      {barUpdateResult && (
        <div className="fixed bottom-5 right-5 z-[9999] w-[min(360px,calc(100vw-2.5rem))] overflow-hidden rounded-xl border border-sky-500/60 bg-stone-950/95 text-left shadow-[0_18px_55px_rgba(0,0,0,0.55)] ring-1 ring-sky-200/10 backdrop-blur">
          <div className="flex items-center justify-between gap-3 border-b border-sky-800/30 bg-sky-900/25 px-4 py-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-sky-100" style={{ fontFamily: "'Cinzel', serif" }}>
                {barUpdateResult.barName}
              </div>
              <div className="text-[11px] uppercase tracking-[0.16em] text-sky-300/80">Bar Update</div>
            </div>
            <span className="shrink-0 rounded-lg border border-sky-400/35 bg-sky-400/10 px-3 py-1 text-xl font-black text-sky-100">
              {barUpdateResult.previousValue} → {barUpdateResult.nextValue}
            </span>
          </div>
          <div className="space-y-3 px-4 py-3">
            <code className="block truncate rounded border border-stone-700/60 bg-black/35 px-2 py-1 text-xs text-stone-300">
              {barUpdateResult.formula} ({barUpdateResult.delta >= 0 ? '+' : ''}{barUpdateResult.delta})
            </code>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBarUpdateResult(null)}
                className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-stone-300 transition hover:border-stone-500 hover:text-stone-100"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void undoBarUpdate(barUpdateResult)}
                className="rounded-lg border border-amber-500/55 bg-amber-600/20 px-3 py-2 text-xs font-bold text-amber-100 transition hover:bg-amber-600/35"
              >
                Take it back
              </button>
            </div>
          </div>
        </div>
      )}
      {itemUpdateResult && (
        <button
          type="button"
          onClick={() => setItemUpdateResult(null)}
          className="fixed bottom-5 right-5 z-[9999] w-[min(360px,calc(100vw-2.5rem))] overflow-hidden rounded-xl border border-emerald-500/60 bg-stone-950/95 text-left shadow-[0_18px_55px_rgba(0,0,0,0.55)] ring-1 ring-emerald-200/10 backdrop-blur transition hover:border-emerald-300"
        >
          <div className="flex items-center justify-between gap-3 border-b border-emerald-800/30 bg-emerald-900/25 px-4 py-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-emerald-100" style={{ fontFamily: "'Cinzel', serif" }}>
                {itemUpdateResult.itemName}
              </div>
              <div className="text-[11px] uppercase tracking-[0.16em] text-emerald-300/80">Item Update</div>
            </div>
            <span className="shrink-0 rounded-lg border border-emerald-400/35 bg-emerald-400/10 px-3 py-1 text-xl font-black text-emerald-100">
              {itemUpdateResult.previousQuantity} → {itemUpdateResult.nextQuantity}
            </span>
          </div>
          <div className="space-y-2 px-4 py-3">
            <code className="block truncate rounded border border-stone-700/60 bg-black/35 px-2 py-1 text-xs text-stone-300">
              {itemUpdateResult.formula} ({itemUpdateResult.delta >= 0 ? '+' : ''}{itemUpdateResult.delta})
            </code>
            <div className="font-mono text-[11px] text-stone-500">{itemUpdateResult.itemId}</div>
          </div>
        </button>
      )}
      {itemUpdateWarning && (
        <button
          type="button"
          onClick={() => setItemUpdateWarning(null)}
          className="fixed bottom-5 right-5 z-[10000] w-[min(360px,calc(100vw-2.5rem))] rounded-xl border border-rose-500/60 bg-rose-950/95 px-4 py-3 text-left text-sm font-bold text-rose-100 shadow-[0_18px_55px_rgba(0,0,0,0.55)] ring-1 ring-rose-200/10 backdrop-blur transition hover:border-rose-300"
        >
          {itemUpdateWarning}
        </button>
      )}
      {itemUpdateChoiceRequest && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-emerald-700/50 bg-stone-950 p-5 shadow-[0_0_40px_rgba(16,185,129,0.18)]">
            <h3 className="text-lg font-bold text-emerald-100" style={{ fontFamily: "'Cinzel', serif" }}>
              {itemUpdateChoiceRequest.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-stone-300">
              Choose which item should receive this quantity update.
            </p>
            <div className="mt-4 max-h-[360px] space-y-2 overflow-y-auto pr-1">
              {itemUpdateChoiceRequest.items.map((item) => (
                <button
                  key={`${item.kind}:${item.id}`}
                  type="button"
                  onClick={() => {
                    if (item.kind !== 'missing') itemUpdateChoiceRequest.resolve(item);
                  }}
                  disabled={item.kind === 'missing'}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-xl border border-emerald-900/35 bg-emerald-950/15 p-3 text-left transition hover:border-emerald-500/60 hover:bg-emerald-900/25 disabled:cursor-not-allowed disabled:border-rose-900/35 disabled:bg-rose-950/15 disabled:opacity-75"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-emerald-100">{item.name}</span>
                    <span className="block truncate font-mono text-xs text-stone-500">{item.id}</span>
                  </span>
                  <span className={`self-center rounded-lg border bg-black/30 px-3 py-1 font-mono text-sm ${item.kind === 'missing' ? 'border-rose-600/30 text-rose-200' : 'border-emerald-600/30 text-emerald-100'}`}>
                    {item.kind === 'missing' ? 'Not found' : `Qty ${item.quantity}`}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => itemUpdateChoiceRequest.resolve(null)}
                className="rounded-lg border border-stone-700 bg-stone-900 px-4 py-2 text-sm text-stone-300 transition hover:border-stone-500 hover:text-stone-100"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {localInputRequest && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-cyan-700/50 bg-stone-950 p-5 shadow-[0_0_40px_rgba(34,211,238,0.18)]">
            <h3 className="text-lg font-bold text-cyan-100" style={{ fontFamily: "'Cinzel', serif" }}>
              {localInputRequest.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-stone-300">
              This roll needs temporary local input values.
            </p>
            <div className="mt-4 space-y-3">
              {localInputRequest.variables.map((variable, index) => (
                <label key={variable.id} className="block rounded-xl border border-cyan-900/35 bg-cyan-950/15 p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300/70">
                    {variable.description || 'Input Value'}
                  </span>
                  <span className="mt-1 block font-mono text-xs text-stone-400">@@{variable.id}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={localInputDrafts[variable.id] ?? ''}
                    onChange={(event) => {
                      setLocalInputDrafts(prev => ({ ...prev, [variable.id]: event.target.value.replace(',', '.').replace(/[^\d.-]/g, '') }));
                      setLocalInputError('');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') submitLocalInputs();
                      if (event.key === 'Escape') localInputRequest.resolve(null);
                    }}
                    autoFocus={index === 0}
                    className="mt-2 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-sm font-mono text-cyan-100 focus:border-cyan-500/60 focus:outline-none"
                    placeholder="0"
                  />
                </label>
              ))}
            </div>
            {localInputError && (
              <div className="mt-4 rounded-lg border border-red-800/40 bg-red-950/30 px-3 py-2 text-sm text-red-200">
                {localInputError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => localInputRequest.resolve(null)}
                className="rounded-lg border border-stone-700 bg-stone-900 px-4 py-2 text-sm text-stone-300 transition hover:border-stone-500 hover:text-stone-100"
              >
                Cancel
              </button>
              <button
                onClick={submitLocalInputs}
                className="rounded-lg border border-cyan-500/60 bg-cyan-900/40 px-4 py-2 text-sm font-bold text-cyan-100 transition hover:bg-cyan-800/55"
                style={{ fontFamily: "'Cinzel', serif" }}
              >
                Roll
              </button>
            </div>
          </div>
        </div>
      )}
      {formulaEditRequest && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-cyan-700/50 bg-stone-950 p-5 shadow-[0_0_40px_rgba(34,211,238,0.18)]">
            <h3 className="text-lg font-bold text-cyan-100" style={{ fontFamily: "'Cinzel', serif" }}>
              {formulaEditRequest.title}
            </h3>
            {formulaEditRequest.description && (
              <p className="mt-2 text-sm leading-relaxed text-stone-300">{formulaEditRequest.description}</p>
            )}
            <textarea
              autoFocus
              value={formulaEditDraft}
              onChange={(event) => {
                setFormulaEditDraft(event.target.value);
                setFormulaEditError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') formulaEditRequest.resolve(null);
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  formulaEditRequest.resolve(formulaEditDraft.trim());
                }
              }}
              className="mt-4 min-h-28 w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-sm font-mono text-cyan-100 focus:border-cyan-500/60 focus:outline-none"
              placeholder={formulaEditRequest.placeholder || 'Formula or value'}
            />
            {formulaEditError && (
              <div className="mt-4 rounded-lg border border-red-800/40 bg-red-950/30 px-3 py-2 text-sm text-red-200">
                {formulaEditError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => formulaEditRequest.resolve(null)}
                className="rounded-lg border border-stone-700 bg-stone-900 px-4 py-2 text-sm text-stone-300 transition hover:border-stone-500 hover:text-stone-100"
              >
                Cancel
              </button>
              <button
                onClick={() => formulaEditRequest.resolve(formulaEditDraft.trim())}
                className="rounded-lg border border-cyan-500/60 bg-cyan-900/40 px-4 py-2 text-sm font-bold text-cyan-100 transition hover:bg-cyan-800/55"
                style={{ fontFamily: "'Cinzel', serif" }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      {statusPreview && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm" onClick={() => setStatusPreview(null)}>
          <div className="w-full max-w-2xl rounded-2xl border border-violet-700/50 bg-stone-950 p-5 text-violet-50 shadow-[0_0_40px_rgba(167,139,250,0.18)]" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4">
              <div className="text-[11px] uppercase tracking-[0.22em] text-violet-300">Status Export</div>
              <h3 className="mt-1 text-2xl text-white" style={{ fontFamily: "'Cinzel', serif" }}>{statusPreview.name}</h3>
              {statusPreview.description && <p className="mt-3 whitespace-pre-wrap rounded-xl border border-violet-800/25 bg-white/5 p-3 text-sm leading-6 text-stone-200">{statusPreview.description}</p>}
            </div>
            <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
              {(statusPreview.effects || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-700/60 px-3 py-4 text-center text-sm italic text-stone-500">No effects in this status.</div>
              ) : (statusPreview.effects || []).map((effect, index) => (
                <div key={effect.id || index} className="rounded-xl border border-violet-800/25 bg-white/5 px-3 py-2 text-sm">
                  <span className="font-bold text-violet-200">{effect.effectType || 'attribute'}:</span> {resolveEffectTargetLabel(effect)} <code className="text-amber-200">{effect.value || '0'}</code>
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button onClick={() => setStatusPreview(null)} className="rounded-lg border border-stone-700 bg-stone-900 px-4 py-2 text-sm text-stone-300 transition hover:border-stone-500 hover:text-stone-100">Cancel</button>
              <button
                onClick={() => {
                  const payload = buildStatusExportPayload(statusPreview);
                  navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
                    .then(() => setActionMessage('Status JSON copied to clipboard.'))
                    .catch(() => setActionMessage('Clipboard access was blocked.'));
                  setStatusPreview(null);
                }}
                className="rounded-lg border border-cyan-500/60 bg-cyan-900/40 px-4 py-2 text-sm font-bold text-cyan-100 transition hover:bg-cyan-800/55"
              >
                Copy to Clipboard
              </button>
              <button
                onClick={() => {
                  downloadJsonFile(buildStatusExportPayload(statusPreview), safeExportFileName(statusPreview.name, 'status'));
                  setStatusPreview(null);
                }}
                className="rounded-lg border border-violet-500/60 bg-violet-900/40 px-4 py-2 text-sm font-bold text-violet-100 transition hover:bg-violet-800/55"
              >
                Save JSON
              </button>
            </div>
          </div>
        </div>
      )}
      {appliedStatusList && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm" onClick={() => setAppliedStatusList(null)}>
          <div className="w-full max-w-xl rounded-2xl border border-emerald-700/50 bg-stone-950 p-5 text-emerald-50 shadow-[0_0_40px_rgba(16,185,129,0.18)]" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4">
              <div className="text-[11px] uppercase tracking-[0.22em] text-emerald-300">Applied Statuses</div>
              <h3 className="mt-1 text-2xl text-white" style={{ fontFamily: "'Cinzel', serif" }}>{appliedStatusList.title}</h3>
            </div>
            <div className="space-y-2">
              {appliedStatusList.statuses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-700/60 px-3 py-4 text-center text-sm italic text-stone-500">No active/applied status instances found from this source.</div>
              ) : appliedStatusList.statuses.map(status => (
                <button
                  key={status.id}
                  type="button"
                  onClick={() => {
                    setAppliedStatusList(null);
                    navigateToLibraryEntry('status', status.id);
                  }}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-emerald-800/30 bg-white/5 px-4 py-3 text-left transition hover:border-amber-400/45 hover:bg-amber-950/25"
                >
                  <span className="truncate font-bold text-emerald-50">{status.name || status.id}</span>
                  <span className="rounded-lg border border-emerald-500/25 bg-black/25 px-3 py-1 text-xs text-emerald-100">{status.active === false ? 'Inactive' : 'Active'}</span>
                </button>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button onClick={() => setAppliedStatusList(null)} className="rounded-lg border border-stone-700 bg-stone-900 px-4 py-2 text-sm text-stone-300 transition hover:border-stone-500 hover:text-stone-100">Close</button>
            </div>
          </div>
        </div>
      )}
      <div className="mx-auto w-full max-w-none 2xl:max-w-[1900px]">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => (onBack ? onBack() : window.history.back())}
            className="inline-flex items-center gap-2 rounded-full border border-amber-900/20 bg-white/45 px-4 py-2 text-sm text-amber-950 hover:bg-white/65 cursor-pointer"
            style={{ fontFamily: "'Cinzel', serif" }}
          >
            <ArrowLeft size={16} /> Back
          </button>
          <div className="rounded-full border border-amber-900/20 bg-white/45 px-4 py-2 text-sm text-stone-700">
            Source Character: <span className="font-bold text-amber-950">{character?.name || characterId}</span>
          </div>
        </div>
        {actionMessage && (
          <div className="mb-4 rounded-xl border border-emerald-900/20 bg-emerald-100/65 px-4 py-3 text-sm font-semibold text-emerald-950">
            {actionMessage}
          </div>
        )}

        {isLoading ? (
          <div className={`${sectionClass} text-center text-lg text-stone-700`}>Loading homebrew library...</div>
        ) : error ? (
          <div className={`${sectionClass} text-center text-lg text-rose-900`}>{error}</div>
        ) : (
          <div className="space-y-6">
            <section className={`${sectionClass} relative overflow-hidden`}>
              <div
                className="absolute inset-x-0 top-0 h-1"
                style={{ background: `linear-gradient(90deg, ${meta.accent}, transparent)` }}
              />
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-amber-900/20 bg-amber-100/60 px-3 py-1 text-xs uppercase tracking-[0.24em] text-amber-950">
                {meta.icon}
                {meta.title}
              </div>
              <h1 className="text-4xl text-amber-950" style={{ fontFamily: "'Cinzel', serif" }}>{meta.title}</h1>
              <p className="mt-3 text-[16px] leading-8 text-stone-800">{meta.subtitle}</p>
            </section>

            <HomebrewPageNav characterId={characterId} currentPage={category as HomebrewPageId} />

            {(filterTabs.length > 1 || category === 'inventory' || category === 'spells') && (
              <div className="sticky top-[4.9rem] z-20 rounded-2xl border border-stone-950/20 bg-stone-950/88 p-3 shadow-[0_16px_34px_rgba(68,38,17,0.22)] backdrop-blur-md">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap gap-2 py-0.5">
                    {filterTabs.map((tab) => {
                      const isActive = activeFilterId === tab.id;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => setActiveFilterId(tab.id)}
                          className={`shrink-0 rounded-xl border px-4 py-2 text-sm font-bold leading-none tracking-wide transition-all cursor-pointer ${
                            isActive
                              ? 'bg-white/10 text-amber-50 shadow-[0_0_18px_rgba(251,191,36,0.16)]'
                              : 'bg-black/25 text-stone-300 hover:bg-white/10 hover:text-amber-100'
                          }`}
                          style={{
                            borderColor: tab.color || meta.accent,
                            boxShadow: isActive ? `0 0 0 1px ${tab.color || meta.accent}55 inset` : undefined,
                            fontFamily: "'Cinzel', serif",
                          }}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {(category === 'inventory' || category === 'spells') && (
                    <label className="flex min-w-[240px] flex-1 items-center gap-2 rounded-xl border border-amber-900/25 bg-black/35 px-3 py-2 text-sm text-amber-100 md:max-w-sm">
                      <Search size={16} className="shrink-0 text-amber-300/75" />
                      <input
                        value={searchTerm}
                        onChange={(event) => setSearchTerm(event.target.value)}
                        placeholder={`Search ${category === 'inventory' ? 'items' : 'spells'}...`}
                        className="min-w-0 flex-1 bg-transparent text-amber-50 placeholder:text-stone-500 focus:outline-none"
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_460px] 2xl:grid-cols-[minmax(0,1fr)_520px]">
              <main className="space-y-6">

              {groups.length === 0 ? (
                <section className={`${sectionClass} text-center text-lg text-stone-700`}>
                  {entries.length === 0 ? 'Nothing to show here yet.' : 'No entries match this filter.'}
                </section>
              ) : groups.map((group) => (
                <section key={group.key} className={sectionClass}>
                  <div
                    className="mb-4 flex items-center gap-2 text-amber-950"
                    style={{ paddingLeft: `${group.depth * 18}px` }}
                  >
                    <FolderOpen size={18} style={{ color: group.color || meta.accent }} />
                    <h2 className="text-2xl" style={{ fontFamily: "'Cinzel', serif" }}>{group.label}</h2>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-2">
                    {group.entries.map((entry) => renderCard(entry))}
                  </div>
                </section>
              ))}
            </main>
            {renderDetail()}
          </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default HomebrewLibraryViewer;
