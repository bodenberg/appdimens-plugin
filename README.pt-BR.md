# AppDimens para ferramentas de design

Um plugin para **Figma, Pixso, MasterGo, Penpot, Sketch e Framer** que usa a mesma matemática das bibliotecas
[AppDimens](https://github.com/bodenberg/appdimens).

> **Idiomas:** [English](README.md) · Português (BR)

![As abas de prévia e de código do plugin](docs/images/interface.png)

- **Prévia.** Selecione uma tela e escolha os aparelhos: o plugin desenha uma cópia para cada um, escalada como o AppDimens vai escalar no app. Sua tela não muda, e o que deixar de caber no elemento pai é listado.
- **Código.** Selecione qualquer camada para ver os tamanhos como chamadas da biblioteca que você usa, por exemplo `9.23.asdp`. O número não é o desenhado: na tela para a qual você desenhou, a chamada devolve exatamente o tamanho do desenho.
- **Tokens.** Leia variáveis ou um arquivo de tokens (JSON DTCG, Tokens Studio, CSS, SCSS), receba o arquivo de tema da sua plataforma e grave os valores de volta com um modo por tela.

O plugin funciona sem internet e não envia nada a lugar nenhum.

## O que cada ferramenta tem

| Ferramenta | Prévia | Código | Ler tokens | Gravar tokens |
|---|---|---|---|---|
| Figma | sim | sim, também no painel de código do Dev Mode | sim | variáveis, um modo por tela |
| Pixso | sim | sim | sim | variáveis, um modo por tela |
| MasterGo | sim | sim | sim | variáveis, um modo por tela |
| Penpot | sim | sim | sim | conjuntos e temas de tokens |
| Sketch | sim | sim | estilos de texto, ou um arquivo | não |
| Framer | não | sim | estilos de texto, ou um arquivo | não |

O código sai para Android (Compose, Views, XML), Kotlin Multiplatform, Swift, Flutter, React Native, CSS para web, .NET, Qt, GTK, LVGL, Roku e Python.

O Adobe XD ficou de fora: a Adobe não aceita mais plugins novos para ele.

## Instalar

O plugin ainda não está nas lojas das ferramentas. Gere os arquivos ou baixe o artefato `appdimens-plugins` da última
[execução do CI](https://github.com/bodenberg/appdimens-plugin/actions/workflows/ci.yml):

```bash
npm ci
npm run package     # dist/ tem uma pasta por ferramenta, release/ tem o mesmo em zip
```

| Ferramenta | Como |
|---|---|
| Figma | No app para computador: **Plugins → Development → Import plugin from manifest…** e escolha `dist/figma/manifest.json` |
| Pixso, MasterGo | No menu de desenvolvimento de plugins, importe `dist/pixso/manifest.json` ou `dist/mastergo/manifest.json` |
| Penpot | `npm run serve -- penpot`, abra o gerenciador de plugins (Ctrl+Alt+P) e instale `http://localhost:4400/manifest.json` |
| Sketch | Dê dois cliques em `dist/sketch/AppDimens.sketchplugin` |
| Framer | Ative **Plugins → Developer Tools**, rode `npm run serve -- framer` e use **Open Development Plugin** |

Penpot e Framer carregam o plugin de um endereço. Para usar com a equipe, coloque a pasta em qualquer hospedagem estática
que envie `Access-Control-Allow-Origin: *`. Se o navegador recusar `http` simples no Framer, passe `--cert` e `--key`.

## Usar

1. **Desenhado para** é a tela para a qual o design foi feito. Começa como a tela selecionada.
2. Escolha uma estratégia para o layout e outra para o texto. `auto` é um bom começo; o
   [guia de estratégias](https://github.com/bodenberg/appdimens-dynamic) explica as outras. Suas próprias estratégias podem ser coladas como JSON em **Mais ajustes**.
3. Se o design está em pixels físicos, como 1170 × 2532, o plugin oferece a divisão.

Os ajustes ficam salvos no arquivo, exceto no MasterGo, onde ficam salvos para cada pessoa.

**Copiar appdimens.config.json**, no fim da aba Código, gera o arquivo de ajustes que as
[skills do AppDimens](https://github.com/bodenberg/appdimens-skills) leem, para um agente escrever código com as mesmas escolhas.

## Limites

- Bordas mantêm a espessura. Alturas de linha automáticas e em porcentagem seguem a fonte.
- Texto cuja fonte não está disponível na ferramenta fica como estava, e é listado.
- Cópias de componentes são desvinculadas na prévia para que o interior seja escalado. **Manter cópias de componentes vinculadas** escala como uma peça só; o Sketch sempre desvincula.
- No Sketch, um texto com vários tamanhos fica com o tamanho da primeira letra.
- Android XML e LVGL só aceitam números inteiros, então os valores são arredondados.
- Uma estratégia personalizada cujo fator depende de cada valor (limites de valor, ou uma fórmula que não é proporcional) não pode ser convertida de volta a partir do desenho. O plugin avisa em vez de adivinhar.
- Chamadas com fração, como `9.23`, no .NET precisam de uma versão do AppDimens.Net mais nova que a 3.6.1.

O que foi testado nas ferramentas reais e o que foi testado só contra as APIs delas está em [docs/testing.md](docs/testing.md) (em inglês).

## Desenvolvimento

```bash
npm run check          # tipos, testes (que geram dist/ antes) e o conteúdo de dist/
npm run conformance    # os casos compartilhados do AppDimens
npm run sync           # copia de novo a matemática dos commits fixados
```

`src/core` não conhece nenhuma ferramenta: transforma uma árvore de camadas em um plano. `src/hosts` tem um arquivo por
ferramenta, `src/ui` a interface comum, e `src/vendor` a matemática do AppDimens, copiada de
[appdimens-web](https://github.com/bodenberg/appdimens-web) e
[appdimens-skills](https://github.com/bodenberg/appdimens-skills) e nunca editada aqui.

## Licença

[Apache 2.0](LICENSE)
