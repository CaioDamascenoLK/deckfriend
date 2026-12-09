# DeckFriend v0.4

Stream Deck caseiro: Arduino UNO + shield TFT 2.4" touch + um app no PC.

> **Novo na v0.3:** o app grava o firmware no UNO sozinho e se atualiza sozinho pelo GitHub.
> Pra configurar isso, siga o **PRIMEIRA-VEZ.md**.

## 1. Gravar o UNO
Pelo app: **Configurações > Firmware do UNO > Gravar firmware no UNO**. Na primeira vez ele baixa o arduino-cli, o pacote do UNO e as bibliotecas sozinho.

Se preferir pela Arduino IDE: instale **MCUFRIEND_kbv**, **Adafruit GFX Library** e **Adafruit TouchScreen** e grave `firmware/DeckFriend_UNO.ino`.

A calibração do touch já está no código (a sua: 0x7789, XP=8, XM=A2, YP=A3, YM=9), e vermelho/azul já vêm corrigidos pra essa tela.

## 2. Rodar o app no PC (modo desenvolvimento)

1. Instale o [Node.js](https://nodejs.org) (18 ou mais novo).
2. Nesta pasta:

```
npm install
npm start
```

O app acha o UNO sozinho. Se não achar, escolha a porta no topo.
**Feche o monitor serial da Arduino IDE/unoFriend**, senão a porta fica ocupada.

Pra gerar o instalador `.exe`: `npm run dist`.

## Como usar

- Clique num botão da tela desenhada pra editar: nome, cor, ícone e ação.
- **Duplo clique** testa o botão. **Arraste** pra trocar de lugar.
- Até 4 páginas de 6 botões. Na tela, as setas da barra de cima trocam de página.
- **Girar a tela**: escolha a orientação em Configurações, ou **segure o meio da barra de cima por 1,5 s** na própria tela pra girar 180°. Em pé vira 2x3.
- Fechar a janela deixa o app na bandeja (perto do relógio). Pra sair, botão direito no ícone.

### Ações
| Ação | Exemplo |
|---|---|
| Mídia e volume | play/pause, próxima, volume, mudo |
| Atalho de teclado | `ctrl+shift+m` (mutar no Discord), `win+shift+s` (print) |
| Digitar texto | um e-mail, uma resposta pronta |
| Abrir programa/arquivo | jogo, pasta, Spotify |
| Abrir site | YouTube, Game Jolt |
| Rodar comando | `code C:\projetos\rune` |
| OBS Studio | gravar, live, trocar cena, mutar fonte, salvar replay |
| Ir para página | pula pra outra página do deck |

### Imagens e GIFs
No editor, **"Escolher imagem ou GIF…"** (ou arraste o arquivo direto em cima do botão). PNG com fundo transparente fica melhor.
- **Ícone**: a imagem fica no lugar do ícone, com o tamanho que você escolher (30% a 100%).
- **Botão inteiro**: a imagem cobre o botão todo e o nome vai desenhado por cima (com acento!). "Preencher" corta as bordas; "Imagem inteira" mostra tudo.
- **Pintar só o formato** deixa a logo branca ou preta, no estilo dos ícones.
- **GIF**: anima no deck. Só a parte que muda entre os quadros vai pela serial, então GIF de ícone com fundo parado roda liso; no botão inteiro fica mais devagar.

O UNO não tem memória pra guardar imagens, então o app manda pela serial sempre que a página aparece (a 500000 baud desde a v0.4). Com o app fechado, os botões de imagem aparecem só com o nome.

### Segurar repete
Marque **"Segurar repete"** (Vol + e Vol - já vêm assim): o botão dispara na hora e, se você segurar, repete umas 8 vezes por segundo até soltar.

Marque **"Acende/apaga a cada toque"** pra botões tipo mudo: aparece uma borda e uma bolinha verde.
Botões do OBS acendem sozinhos (gravando, ao vivo, cena atual, mutado).

### OBS
No OBS: Ferramentas > Configurações do servidor WebSocket > Ativar. Copie a senha e cole em Configurações > OBS Studio no DeckFriend.

## Limitações da v0.1
- Atalhos, mídia e digitar texto funcionam só no Windows (o resto funciona em qualquer sistema).
- Os nomes na tela não têm acento (a fonte do UNO não tem). O app tira os acentos sozinho.

## Protocolo (se quiser mexer)
Serial a 115200, uma linha por comando.
- PC → UNO: `H` olá, `K` estou vivo, `N,pags`, `B,i,cor565,icone,flags,texto`, `X,i,w,h,bytes` + imagem RLE, `D` redesenhar, `S,i,0/1` acender, `M,texto` barra, `G,pag`, `O,rot`
- UNO → PC: `R` ligou, `DECK,1,6,4`, `A` ok, `a` manda mais, `P,i` apertou, `W,pag` quer as imagens, `G,pag` mudou página, `O,rot` girou
