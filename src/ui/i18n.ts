const en = {
  baseScreen: 'Drawn for', fromSelection: 'The selected screen', fromSelectionSize: 'The selected screen ({size})', ownSize: 'Another size…', width: 'Width', height: 'Height',
  layoutStrategy: 'Layout strategy', textStrategy: 'Text strategy', axis: 'Follows', axisS: 'Smallest side', axisW: 'Width', axisH: 'Height',
  more: 'More settings', drawnAt: 'Design scale', drawnAtValue: '{n} px per unit', drawnAt1: '1 px per unit (usual)', aspect: 'Also follow the aspect ratio (the “a” units)',
  custom: 'Custom strategies (JSON)', customHint: 'The same file the libraries load. Its strategies appear in the lists above.', customOption: 'Custom: {id}',
  preview: 'Preview', code: 'Code', tokens: 'Tokens',
  previewEmpty: 'Select a screen, or anything inside one, to see it on other devices.',
  addSize: 'Add a size', add: 'Add', infer: 'Keep free layers on the side they sit on', inferHint: 'For layers with no constraints: right stays right, a bar at the bottom stays there.',
  keep: 'Keep component copies linked', keepHint: 'They are scaled as one piece. Otherwise they are detached in the preview only.',
  create1: 'Create 1 preview', createN: 'Create {n} previews', working: 'Creating…', untouched: 'Your screen is not changed. The previews appear next to it.',
  done1: '1 preview created.', doneN: '{n} previews created.', overflow: '{screen}: no longer fits inside its parent', fonts: '{screen}: text left as it was, its font is not available',
  codeEmpty: 'Select a layer to see its sizes as AppDimens code.', platform: 'Write code for', copy: 'Copy', copied: 'Copied', copyConfig: 'Copy appdimens.config.json',
  sizesUsed: 'Sizes used in the selection', noSizes: 'This layer has no size of its own.', noCall: 'no such call', truncated: 'The selection is very large. Only its first 3000 layers are counted.',
  fillsParent: 'fills', followsContent: 'follows content', keepsSize: '{n} (fixed)',
  readTokens: 'Read from this file', openFile: 'Open a token file', tokensHint: 'Variables, styles and token sets of this file, or a JSON or CSS file exported from any tool.', mode: 'Mode',
  tokensEmpty: 'No sizes were found there.', skipped: '{n} left out', writeVariables: 'Write one mode per screen', writeSets: 'Write one set per screen',
  writeHint: 'Creates “AppDimens” with these sizes on the base screen and on the screens chosen in Preview.', wrote: 'Written: {names}', needBase: 'Choose the screen the design was drawn for first.',
  clashes: 'These names become the same in code: {names}', missing: '{n} sizes have no call in this library and were left out.', file: 'File',
  physical: 'This screen is {size}. It looks drawn in physical pixels.', use: 'Use {n} px per unit',
  noScreen: 'The selection is not inside a screen (a frame).', badFile: 'This file could not be read: {why}',
  l_width: 'Width', l_height: 'Height', l_gap: 'Gap', l_crossGap: 'Gap between lines', l_padding: 'Padding', l_paddingX: 'Horizontal padding', l_paddingY: 'Vertical padding',
  l_padTop: 'Top padding', l_padRight: 'Right padding', l_padBottom: 'Bottom padding', l_padLeft: 'Left padding', l_marTop: 'Top margin', l_marRight: 'Right margin', l_marBottom: 'Bottom margin', l_marLeft: 'Left margin',
  l_radius: 'Corner radius', l_radiusTL: 'Top left corner', l_radiusTR: 'Top right corner', l_radiusBR: 'Bottom right corner', l_radiusBL: 'Bottom left corner',
  l_minWidth: 'Minimum width', l_maxWidth: 'Maximum width', l_minHeight: 'Minimum height', l_maxHeight: 'Maximum height',
  l_fontSize: 'Font size', l_lineHeight: 'Line height', l_letterSpacing: 'Letter spacing', l_paragraphSpacing: 'Paragraph spacing', l_stroke: 'Border',
};
export type Key = keyof typeof en;

const pt: Record<Key, string> = {
  baseScreen: 'Desenhado para', fromSelection: 'A tela selecionada', fromSelectionSize: 'A tela selecionada ({size})', ownSize: 'Outro tamanho…', width: 'Largura', height: 'Altura',
  layoutStrategy: 'Estratégia do layout', textStrategy: 'Estratégia do texto', axis: 'Acompanha', axisS: 'Menor lado', axisW: 'Largura', axisH: 'Altura',
  more: 'Mais ajustes', drawnAt: 'Escala do design', drawnAtValue: '{n} px por unidade', drawnAt1: '1 px por unidade (comum)', aspect: 'Acompanhar também a proporção da tela (unidades com “a”)',
  custom: 'Estratégias personalizadas (JSON)', customHint: 'O mesmo arquivo que as bibliotecas carregam. As estratégias aparecem nas listas acima.', customOption: 'Personalizada: {id}',
  preview: 'Prévia', code: 'Código', tokens: 'Tokens',
  previewEmpty: 'Selecione uma tela, ou algo dentro dela, para ver em outros aparelhos.',
  addSize: 'Adicionar um tamanho', add: 'Adicionar', infer: 'Manter camadas livres no lado em que estão', inferHint: 'Para camadas sem restrições: o que está à direita fica à direita, a barra de baixo fica embaixo.',
  keep: 'Manter cópias de componentes vinculadas', keepHint: 'Elas são escaladas como uma peça só. Sem isso, são desvinculadas apenas na prévia.',
  create1: 'Criar 1 prévia', createN: 'Criar {n} prévias', working: 'Criando…', untouched: 'Sua tela não muda. As prévias aparecem ao lado dela.',
  done1: '1 prévia criada.', doneN: '{n} prévias criadas.', overflow: '{screen}: não cabe mais dentro do elemento pai', fonts: '{screen}: texto mantido como estava, a fonte não está disponível',
  codeEmpty: 'Selecione uma camada para ver os tamanhos como código AppDimens.', platform: 'Escrever código para', copy: 'Copiar', copied: 'Copiado', copyConfig: 'Copiar appdimens.config.json',
  sizesUsed: 'Tamanhos usados na seleção', noSizes: 'Esta camada não tem tamanho próprio.', noCall: 'não existe', truncated: 'A seleção é muito grande. Só as primeiras 3000 camadas entram na conta.',
  fillsParent: 'preenche', followsContent: 'segue o conteúdo', keepsSize: '{n} (fixo)',
  readTokens: 'Ler deste arquivo', openFile: 'Abrir arquivo de tokens', tokensHint: 'Variáveis, estilos e conjuntos de tokens deste arquivo, ou um JSON ou CSS exportado de qualquer ferramenta.', mode: 'Modo',
  tokensEmpty: 'Nenhum tamanho foi encontrado ali.', skipped: '{n} deixados de fora', writeVariables: 'Gravar um modo por tela', writeSets: 'Gravar um conjunto por tela',
  writeHint: 'Cria “AppDimens” com estes tamanhos na tela base e nas telas escolhidas em Prévia.', wrote: 'Gravado: {names}', needBase: 'Escolha primeiro a tela para a qual o design foi desenhado.',
  clashes: 'Estes nomes ficam iguais no código: {names}', missing: '{n} tamanhos não existem nesta biblioteca e ficaram de fora.', file: 'Arquivo',
  physical: 'Esta tela tem {size}. Parece desenhada em pixels físicos.', use: 'Usar {n} px por unidade',
  noScreen: 'A seleção não está dentro de uma tela (um frame).', badFile: 'Não foi possível ler este arquivo: {why}',
  l_width: 'Largura', l_height: 'Altura', l_gap: 'Espaço entre itens', l_crossGap: 'Espaço entre linhas', l_padding: 'Espaço interno', l_paddingX: 'Espaço interno horizontal', l_paddingY: 'Espaço interno vertical',
  l_padTop: 'Espaço interno acima', l_padRight: 'Espaço interno à direita', l_padBottom: 'Espaço interno abaixo', l_padLeft: 'Espaço interno à esquerda', l_marTop: 'Margem acima', l_marRight: 'Margem à direita', l_marBottom: 'Margem abaixo', l_marLeft: 'Margem à esquerda',
  l_radius: 'Raio dos cantos', l_radiusTL: 'Canto superior esquerdo', l_radiusTR: 'Canto superior direito', l_radiusBR: 'Canto inferior direito', l_radiusBL: 'Canto inferior esquerdo',
  l_minWidth: 'Largura mínima', l_maxWidth: 'Largura máxima', l_minHeight: 'Altura mínima', l_maxHeight: 'Altura máxima',
  l_fontSize: 'Tamanho da fonte', l_lineHeight: 'Altura da linha', l_letterSpacing: 'Espaço entre letras', l_paragraphSpacing: 'Espaço entre parágrafos', l_stroke: 'Borda',
};

let table: Record<Key, string> = en;
export function setLocale(locale: string): void {
  const isPt = /^pt\b/i.test(locale);
  table = isPt ? pt : en;
  document.documentElement.lang = isPt ? 'pt-BR' : 'en';
}
export const t = (key: Key, values: Record<string, string | number> = {}): string => table[key].replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
export const isKey = (text: string): text is Key => Object.hasOwn(en, text);
