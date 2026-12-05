import { generativeTheme } from '../../domain/generative-ui/generativeTheme';
import { intentTemplate } from '../../domain/generative-ui/intentTemplate';
import { layoutMacros } from '../../domain/generative-ui/layoutMacros';

const treeGrammar = [
  'Containers: {kind:"stack"|"row"|"grid"|"layer", children:[...], gap?, padding?: n|[v,h], align?: start|center|end, justify?: start|center|end|space-between, columns? (grid), fill?: color, radius?: true, hug?: true}.',
  'Leaves: {kind:"heading"|"text", text, role?, color?, align?: left|center|right, size?, font?} · {kind:"bullets", items:[...]} · {kind:"media", source?: {assetId}|{url}|{mediaRef}} (omitted source = placeholder) · {kind:"stat", value, label?} · {kind:"cta", text} · {kind:"icon", glyph?} · {kind:"shape", shape?: rect|ellipse|rounded-rect, fill?} · {kind:"spacer"}.',
  'Sizing on any node: weight (share of free space), width, height. Numbers are 1080p pixels and scale with the slide.',
  'Leaves may name a slot ({kind:"heading", slot:"title"}); unnamed leaves get slots like heading, text2. Edit them later with edit_slides set paths.',
  'Lists: {kind:"repeat", slot:"cards", min?, max?, template:{...leaves with slot names}} binds slots.cards[i].<name>.',
];

function listLayouts() {
  return {
    layouts: layoutMacros.names.map((name) => {
      const macro = layoutMacros.definitions[name];
      return macro ? `${intentTemplate.signature(name, macro.tree)} — ${macro.description}` : name;
    }),
    colors: [...generativeTheme.colorTokens, '#RRGGBB'],
    roles: [...generativeTheme.typeRoles],
    notes:
      'Slots ending in ? are optional; [] takes a list; [n] takes exactly n items. Missing media becomes a placeholder.',
  };
}

function listTree() {
  return {
    grammar: treeGrammar,
    colors: [...generativeTheme.colorTokens, '#RRGGBB'],
    roles: [...generativeTheme.typeRoles],
  };
}

export const generativeCatalog = { listLayouts, listTree };
