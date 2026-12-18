import { placeholderImage } from '../../domain/assets/placeholderImage';
import { textThemeCommands } from '../../domain/commands/elements/text-theme-commands';
import { defaultPresentationTheme } from '../../domain/documents/defaultPresentationTheme';
import type {
  Asset,
  Page,
  PresentationTheme,
  ProjectDocument,
  ThemePalette,
} from '../../domain/documents/model';
import { generativeTheme } from '../../domain/generative-ui/generativeTheme';
import { intentTemplate } from '../../domain/generative-ui/intentTemplate';
import type {
  IntentProblem,
  SlideIntentRecord,
  SlotValues,
  TextMeasurer,
  TypeRole,
  TypeRoleStyle,
} from '../../domain/generative-ui/slideIntentModel';
import { slideIntentSync } from '../../domain/generative-ui/slideIntentSync';
import { slotPath } from '../../domain/generative-ui/slotPath';
import { slideIntentCompiler, type SlideIntentSource } from '../generative-ui/slideIntentCompiler';
import { slideIntentRelayout } from '../generative-ui/slideIntentRelayout';
import {
  slideUpsertService,
  type SlideMediaContentInput,
  type SlideUpsertBatch,
} from './slideUpsertService';

export interface FontRequest {
  family: string;
  fontWeight: number;
}

export interface ComposeSlideInput {
  layout?: string;
  tree?: unknown;
  slots?: SlotValues;
  name?: string;
  notes?: string;
  background?: string;
}

export interface ComposeSlidesInput {
  requestId: string;
  mode?: 'append' | 'replace' | 'insert';
  at?: number;
  slides: ComposeSlideInput[];
}

export interface EditSlideInput {
  slide: number | string;
  set?: Record<string, unknown>;
  unset?: string[];
  layout?: string;
  background?: string;
  name?: string;
  notes?: string;
}

export interface EditSlidesInput {
  edits: EditSlideInput[];
}

export interface SetThemeInput {
  themeId?: string;
  name?: string;
  palette?: Partial<Record<'accent' | 'background' | 'surface' | 'text' | 'muted', string>>;
  fonts?: { heading?: string; body?: string };
  roles?: Partial<Record<TypeRole, Partial<TypeRoleStyle>>>;
}

export type SlideOutcome =
  | { slideNumber: number; slideId: string; problems?: IntentProblem[] }
  | { index: number; error: string; problems?: IntentProblem[] };

export interface SlideCompositionOptions {
  getProject(): ProjectDocument;
  applyProject(project: ProjectDocument, activePageId?: string): void;
  ensureFonts(project: ProjectDocument, fonts: FontRequest[]): Promise<ProjectDocument>;
  waitForFonts?(fonts: FontRequest[]): Promise<void>;
  resolveMedia(
    input: SlideMediaContentInput,
    context: { elementId: string; type: 'gif' | 'image' | 'video' },
  ): Promise<Asset>;
  measurer: TextMeasurer;
  createId(prefix: string): string;
}

interface ApplyTarget {
  slideNumber?: number;
  slideId?: string;
  insertAt?: number;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const placeholderAsset: Asset = {
  id: placeholderImage.PLACEHOLDER_IMAGE_ASSET_ID,
  type: 'image',
  name: placeholderImage.PLACEHOLDER_IMAGE_NAME,
  mimeType: placeholderImage.PLACEHOLDER_IMAGE_MIME_TYPE,
  objectUrl: placeholderImage.PLACEHOLDER_IMAGE_URL,
  storage: 'inline',
};

function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'Slide composition failed.';
}

function withoutEmptyProblems<T extends { problems?: IntentProblem[] }>(outcome: T): T {
  if (outcome.problems?.length) return outcome;
  const { problems, ...rest } = outcome;
  void problems;
  return rest as T;
}

function themeFonts(theme: PresentationTheme): FontRequest[] {
  const fonts = new Map<string, FontRequest>();
  for (const role of generativeTheme.typeRoles) {
    const style = generativeTheme.roleStyle(role, theme);
    const family =
      style.font === 'heading'
        ? theme.typography.headingFontFamily
        : style.font === 'body'
          ? theme.typography.bodyFontFamily
          : style.font;
    fonts.set(`${family.toLowerCase()}:${style.weight}`, { family, fontWeight: style.weight });
  }
  return [...fonts.values()];
}

function elementFonts(elements: SlideUpsertBatch['elements']): FontRequest[] {
  const fonts = new Map<string, FontRequest>();
  for (const element of elements) {
    if (element.type !== 'text') continue;
    fonts.set(`${element.style.fontFamily.toLowerCase()}:${element.style.fontWeight}`, {
      family: element.style.fontFamily,
      fontWeight: element.style.fontWeight,
    });
  }
  return [...fonts.values()];
}

function slideName(source: SlideIntentSource, fallback: string) {
  for (const key of ['title', 'heading', 'quote', 'value']) {
    const value = source.slots[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120);
  }
  return fallback;
}

function isEmptyStarterDeck(project: ProjectDocument) {
  const [page] = project.pages;
  return (
    project.pages.length === 1 && page !== undefined && page.elementIds.length === 0 && !page.intent
  );
}

function sourceFromInput(input: ComposeSlideInput): {
  source?: SlideIntentSource;
  problems: IntentProblem[];
} {
  const slots = input.slots ?? {};
  if (Boolean(input.layout) === Boolean(input.tree)) {
    return {
      problems: [
        {
          slot: 'layout',
          problem: 'invalid-tree',
          message: 'Provide exactly one of layout or tree.',
        },
      ],
    };
  }
  if (input.layout) {
    return { source: { layout: input.layout, slots, background: input.background }, problems: [] };
  }
  const normalized = intentTemplate.normalizeTree(input.tree, slots);
  if (!normalized.tree) return { problems: normalized.problems };
  return {
    source: { tree: normalized.tree, slots: normalized.slots, background: input.background },
    problems: [],
  };
}

function reviveBindings(record: SlideIntentRecord, path: string): SlideIntentRecord {
  const bindings = Object.fromEntries(
    Object.entries(record.bindings).map(([bindingPath, binding]) => {
      const covered =
        bindingPath === path ||
        bindingPath.startsWith(`${path}.`) ||
        bindingPath.startsWith(`${path}[`);
      if (!covered || !binding.removed) return [bindingPath, binding];
      const { removed, ...rest } = binding;
      void removed;
      return [bindingPath, rest];
    }),
  );
  return { ...record, bindings };
}

function create(options: SlideCompositionOptions) {
  // The editor commits through React state, so getProject() can lag behind a project applied a
  // moment ago. Within one call, each slide builds on the project the previous slide produced.
  let pending: ProjectDocument | undefined;
  const latestProject = () => pending ?? options.getProject();
  const commit = (project: ProjectDocument, activePageId?: string) => {
    pending = project;
    options.applyProject(project, activePageId);
  };
  let queue: Promise<unknown> = Promise.resolve();
  // Calls run one at a time so concurrent agent requests never interleave slide writes.
  function batch<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(async () => {
      pending = undefined;
      try {
        return await run();
      } finally {
        pending = undefined;
      }
    });
    queue = next.catch(() => undefined);
    return next;
  }
  const waitForFonts = (fonts: FontRequest[]) =>
    options.waitForFonts ? options.waitForFonts(fonts) : Promise.resolve();

  async function prepareThemeFonts(project: ProjectDocument) {
    const fonts = themeFonts(generativeTheme.activeTheme(project));
    const prepared = await options.ensureFonts(project, fonts);
    await waitForFonts(fonts);
    return prepared;
  }

  // Compiles one slide intent and writes it through the exact-primitive upsert path, so fonts,
  // media, validation, and undo behave exactly as they do for upsert_slide_content.
  async function applyIntent(
    startProject: ProjectDocument,
    source: SlideIntentSource,
    target: ApplyTarget,
    details: {
      requestId: string;
      mode: 'merge' | 'replace';
      idPrefix: string;
      name?: string | undefined;
      notes?: string | undefined;
      previousPage?: Page | undefined;
      previousIntent?: SlideIntentRecord | undefined;
    },
  ): Promise<SlideOutcome | { failure: IntentProblem[]; message: string }> {
    let project = await prepareThemeFonts(startProject);
    const pageSize = details.previousPage ?? project.pages[0] ?? { width: 1920, height: 1080 };
    const compileOnce = (current: ProjectDocument) =>
      slideIntentCompiler.compile({
        intent: source,
        page: { width: pageSize.width, height: pageSize.height },
        theme: generativeTheme.activeTheme(current),
        measurer: options.measurer,
        idPrefix: details.idPrefix,
        ...(details.previousIntent
          ? { previous: { bindings: details.previousIntent.bindings, elements: current.elements } }
          : {}),
      });
    let compiled = compileOnce(project);
    if (!compiled.ok) {
      return {
        failure: compiled.problems,
        message: compiled.problems.map((problem) => problem.message ?? problem.problem).join(' '),
      };
    }
    const overrideFonts = elementFonts(compiled.elements);
    const fontCount = Object.keys(project.fonts ?? {}).length;
    project = await options.ensureFonts(project, overrideFonts);
    if (Object.keys(project.fonts ?? {}).length !== fontCount) {
      await waitForFonts(overrideFonts);
      compiled = compileOnce(project);
    }
    if (
      compiled.elements.some(
        (element) => element.type === 'image' && element.content.assetId === placeholderAsset.id,
      ) &&
      !project.assets[placeholderAsset.id]
    ) {
      project = {
        ...project,
        assets: { ...project.assets, [placeholderAsset.id]: placeholderAsset },
      };
    }

    const previousIds = new Set(compiled.elements.map((element) => element.elementId));
    const staleIds = details.previousIntent
      ? Object.values(details.previousIntent.bindings)
          .filter((binding) => !binding.removed && !previousIds.has(binding.elementId))
          .map((binding) => binding.elementId)
          .filter((elementId) => details.previousPage?.elementIds.includes(elementId))
      : [];
    const batch: SlideUpsertBatch = {
      requestId: details.requestId,
      ...(target.slideId
        ? { slideId: target.slideId }
        : { slideNumber: target.slideNumber ?? project.pages.length + 1 }),
      mode: details.mode,
      slide: {
        name:
          details.name ??
          (details.previousPage && details.mode === 'merge'
            ? details.previousPage.name
            : slideName(source, `Slide ${target.slideNumber ?? project.pages.length + 1}`)),
        background: { type: 'color', color: compiled.background },
        ...(details.notes !== undefined ? { speakerNotes: details.notes } : {}),
      },
      elements: compiled.elements,
      ...(staleIds.length ? { deleteElementIds: staleIds } : {}),
    };
    const result = await slideUpsertService.apply(project, batch, {
      createId: (prefix) => options.createId(prefix),
      resolveMedia: (media, context) => options.resolveMedia(media, context),
    });
    const pages = [...result.project.pages];
    const index = result.slideNumber - 1;
    const written = pages[index] as Page;
    const keptBuilds =
      details.mode === 'merge'
        ? (details.previousPage?.animationBuilds ?? []).filter((build) =>
            written.elementIds.includes(build.elementId),
          )
        : written.animationBuilds;
    pages[index] = {
      ...written,
      intent: compiled.record,
      ...(keptBuilds?.length ? { animationBuilds: keptBuilds } : {}),
    };
    let slideNumber = result.slideNumber;
    if (target.insertAt !== undefined && target.insertAt - 1 < index) {
      const [moved] = pages.splice(index, 1);
      pages.splice(target.insertAt - 1, 0, moved as Page);
      slideNumber = target.insertAt;
    }
    commit({ ...result.project, pages }, result.slideId);
    return withoutEmptyProblems({
      slideNumber,
      slideId: result.slideId,
      problems: compiled.problems,
    });
  }

  function failureOutcome(
    index: number,
    outcome: { failure: IntentProblem[]; message: string },
  ): SlideOutcome {
    return { index, error: outcome.message, problems: outcome.failure };
  }

  async function composeSlides(input: ComposeSlidesInput) {
    if (input.slides.length === 0) throw new Error('slides must contain at least one slide.');
    const mode = input.mode ?? 'append';
    const startCount = latestProject().pages.length;
    if (
      (mode === 'replace' || mode === 'insert') &&
      (!input.at || input.at < 1 || input.at > startCount + 1)
    ) {
      throw new Error(`at must be a slide number from 1 to ${startCount + 1} for ${mode}.`);
    }
    const fillStarter = mode === 'append' && isEmptyStarterDeck(latestProject());
    const slides: SlideOutcome[] = [];
    let offset = 0;
    for (const [index, slide] of input.slides.entries()) {
      const { source, problems } = sourceFromInput(slide);
      if (!source) {
        slides.push({
          index,
          error: problems.map((problem) => problem.message ?? problem.problem).join(' '),
          problems,
        });
        continue;
      }
      try {
        const project = latestProject();
        let target: ApplyTarget;
        let previousPage: Page | undefined;
        if (mode === 'replace') {
          const slideNumber = (input.at ?? 1) + offset;
          previousPage = project.pages[slideNumber - 1];
          target = previousPage
            ? { slideId: previousPage.id }
            : { slideNumber: project.pages.length + 1 };
        } else if (fillStarter && offset === 0) {
          previousPage = project.pages[0];
          target = { slideId: previousPage?.id ?? '' };
        } else if (mode === 'insert') {
          target = { slideNumber: project.pages.length + 1, insertAt: (input.at ?? 1) + offset };
        } else {
          target = { slideNumber: project.pages.length + 1 };
        }
        const outcome = await applyIntent(project, source, target, {
          requestId: `${input.requestId}:${index}`,
          mode: 'replace',
          idPrefix: previousPage?.id ?? options.createId('gen'),
          name: slide.name,
          notes: slide.notes,
          previousPage,
        });
        if ('failure' in outcome) slides.push(failureOutcome(index, outcome));
        else {
          slides.push(outcome);
          offset += 1;
        }
      } catch (error) {
        slides.push({ index, error: describeError(error) });
      }
    }
    return { slides };
  }

  function findPage(project: ProjectDocument, slide: number | string) {
    if (typeof slide === 'number') return project.pages[slide - 1];
    return project.pages.find((page) => page.id === slide);
  }

  async function editSlides(input: EditSlidesInput) {
    const slides: SlideOutcome[] = [];
    for (const [index, edit] of input.edits.entries()) {
      try {
        const project = latestProject();
        const page = findPage(project, edit.slide);
        if (!page) throw new Error(`Unknown slide: ${edit.slide}.`);
        if (!page.intent) {
          throw new Error(
            `Slide ${edit.slide} was not composed from intent; use compose_slides with mode "replace" or upsert_slide_content.`,
          );
        }
        let record = slideIntentSync.sync(page, project.elements) as SlideIntentRecord;
        let slots = record.slots;
        for (const path of edit.unset ?? []) slots = slotPath.unset(slots, path);
        for (const [path, value] of Object.entries(edit.set ?? {})) {
          slots = slotPath.set(slots, path, value);
          record = reviveBindings(record, path);
        }
        const background = edit.background ?? record.background;
        const source: SlideIntentSource = {
          ...((edit.layout ?? record.layout)
            ? { layout: edit.layout ?? record.layout }
            : { tree: record.tree }),
          slots,
          background,
        };
        const outcome = await applyIntent(
          project,
          source,
          { slideId: page.id },
          {
            requestId: options.createId('edit'),
            mode: 'merge',
            idPrefix: page.id,
            name: edit.name,
            notes: edit.notes,
            previousPage: page,
            previousIntent: record,
          },
        );
        slides.push('failure' in outcome ? failureOutcome(index, outcome) : outcome);
      } catch (error) {
        slides.push({ index, error: describeError(error) });
      }
    }
    return { slides };
  }

  function buildTheme(project: ProjectDocument, input: SetThemeInput): PresentationTheme {
    const baseId = input.themeId ?? project.themeId ?? defaultPresentationTheme.id;
    const existing =
      baseId === defaultPresentationTheme.id ? defaultPresentationTheme : project.themes?.[baseId];
    const hasOverrides = Boolean(input.palette || input.fonts || input.roles || input.name);
    if (!existing && input.themeId && !hasOverrides)
      throw new Error(`Unknown themeId: ${input.themeId}.`);
    const base = existing ?? generativeTheme.activeTheme(project);
    if (!hasOverrides) return base;
    for (const [key, value] of Object.entries(input.palette ?? {})) {
      if (!HEX_COLOR.test(value)) throw new Error(`palette.${key} must be #RRGGBB.`);
    }
    for (const [role, style] of Object.entries(input.roles ?? {})) {
      if (style.color !== undefined && !generativeTheme.isColorValue(style.color)) {
        throw new Error(`roles.${role}.color must be a theme token or #RRGGBB.`);
      }
    }
    const palette: ThemePalette = {
      ...base.palette,
      ...(input.palette?.accent ? { accent: input.palette.accent } : {}),
      ...(input.palette?.background ? { background: input.palette.background } : {}),
      ...(input.palette?.surface ? { surface: input.palette.surface } : {}),
      ...(input.palette?.text ? { text: input.palette.text } : {}),
      ...(input.palette?.muted ? { mutedText: input.palette.muted } : {}),
    };
    const roles = { ...(base.typography.roles ?? {}) };
    for (const [role, style] of Object.entries(input.roles ?? {})) {
      roles[role as TypeRole] = { ...(roles[role as TypeRole] ?? {}), ...style };
    }
    const reusableId =
      input.themeId && input.themeId !== defaultPresentationTheme.id ? input.themeId : undefined;
    const slug =
      (input.name ?? 'custom')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'custom';
    return {
      id: reusableId ?? `theme-${slug}`,
      name: input.name ?? (reusableId ? base.name : 'Custom theme'),
      palette,
      typography: {
        headingFontFamily: input.fonts?.heading ?? base.typography.headingFontFamily,
        bodyFontFamily: input.fonts?.body ?? base.typography.bodyFontFamily,
        ...(Object.keys(roles).length ? { roles } : {}),
      },
    };
  }

  async function setTheme(input: SetThemeInput) {
    const project = latestProject();
    const theme = buildTheme(project, input);
    let next =
      theme.id === defaultPresentationTheme.id
        ? { ...project, themeId: theme.id }
        : new textThemeCommands.ApplyThemeCommand(theme.id).execute(
            new textThemeCommands.SaveThemeCommand(theme).execute(project),
          );
    next = await prepareThemeFonts(next);
    const relayout = slideIntentRelayout.relayoutProject(next, options.measurer);
    commit(relayout.project);
    return {
      themeId: theme.id,
      slidesRelaidOut: relayout.relaidOut,
      ...(relayout.problems.length ? { problems: relayout.problems } : {}),
    };
  }

  return {
    composeSlides: (input: ComposeSlidesInput) => batch(() => composeSlides(input)),
    editSlides: (input: EditSlidesInput) => batch(() => editSlides(input)),
    setTheme: (input: SetThemeInput) => batch(() => setTheme(input)),
  };
}

export const slideCompositionCapability = { create };
