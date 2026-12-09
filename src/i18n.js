'use strict';
// DeckFriend: tradução da interface (português -> inglês)
// O app é escrito em português. Em inglês, um observador troca os textos que aparecem na tela
// usando este dicionário (frases exatas), padrões com variáveis e trechos de mensagens.
window.I18N = (function () {
  const EN = {
    // topo, abas, cartões
    'Procurando o UNO…': 'Looking for the UNO…', 'Porta': 'Port', 'Reconectar': 'Reconnect', 'Automático': 'Automatic',
    'Botão': 'Button', 'Configurações': 'Settings', 'Atividade': 'Activity',
    'Clique num botão pra editar. Duplo clique testa. Arraste pra trocar de lugar.': 'Click a button to edit it. Double-click tests it. Drag to swap places.',
    '+ página': '+ page', '+ pasta': '+ folder', 'apagar página': 'delete page', 'apagar pasta': 'delete folder', '◀ voltar': '◀ back',
    // editor de botão
    'Nome (aparece na tela)': 'Name (shown on the screen)', 'Ex: Play': 'e.g. Play',
    'Até 11 letras, sem acento (a tela do UNO não tem acentos). Até 7 letras fica com letra grande.': 'Up to 11 characters, no accents (the UNO font has none). Up to 7 characters uses big letters.',
    'Cor': 'Color', 'Ícone': 'Icon', 'nada': 'none',
    'Botão vivo (mostra informação na tela)': 'Live button (shows information on the screen)',
    'Não (botão normal)': 'No (regular button)', 'Relógio': 'Clock', 'Uso da CPU': 'CPU usage', 'Uso da RAM': 'RAM usage',
    'Música tocando (Windows)': 'Now playing (Windows)', 'Visualizador de música': 'Music visualizer', 'Dado de RPG': 'RPG dice', 'Dado': 'Dice',
    'Tocar no botão rola o dado (no lugar da ação).': 'Tapping the button rolls the dice (instead of an action).',
    'Mostra o que está tocando no Windows (Spotify, YouTube, etc). Dica: deixe a ação como Play/Pause.': 'Shows what is playing on Windows (Spotify, YouTube, etc). Tip: set the action to Play/Pause.',
    'Escuta o som que está saindo do PC (qualquer programa) e desenha as barrinhas. Na primeira vez o Windows pode pedir permissão.': 'Listens to the sound coming out of the PC (any program) and draws the bars. Windows may ask for permission the first time.',
    'O nome do botão (se tiver) aparece pequeno em cima. Atualiza sozinho uma vez por segundo.': 'The button name (if any) shows small at the top. Updates by itself every second.',
    'Ou uma imagem / GIF seu': 'Or your own image / GIF', 'Escolher imagem ou GIF…': 'Choose image or GIF…', 'Trocar imagem': 'Change image', 'Remover': 'Remove',
    'GIF animado': 'animated GIF', 'Ícone ': 'Icon ', 'Botão inteiro': 'Whole button', 'Tamanho': 'Size', 'Encaixe': 'Fit',
    'Preencher o botão (corta as bordas)': 'Fill the button (crops the edges)', 'Imagem inteira (sobra cor nas bordas)': 'Whole image (color shows at the edges)',
    'O nome aparece desenhado em cima da imagem, e aqui acento funciona.': 'The name is drawn over the image (accents work here).',
    ' Pintar só o formato (branco ou preto, no estilo dos ícones)': ' Paint only the shape (white or black, like the icons)',
    'PNG com fundo transparente fica melhor. Dica: dá pra arrastar o arquivo direto em cima do botão.': 'PNG with a transparent background looks best. Tip: you can drag the file right onto the button.',
    'GIF no botão inteiro anima mais devagar (é muito pixel pra serial). Como ícone fica bem mais fluido.': 'A whole-button GIF animates slower (lots of pixels for the serial port). As an icon it is much smoother.',
    'Só a parte que muda de um quadro pro outro vai pro deck, então GIF com fundo parado anima bem.': 'Only what changes between frames goes to the deck, so GIFs with a still background animate well.',
    'Quando apertar': 'When pressed',
    'Nada': 'Nothing', 'Mídia e volume': 'Media and volume', 'Atalho de teclado': 'Keyboard shortcut', 'Digitar um texto': 'Type some text',
    'Abrir programa ou arquivo': 'Open program or file', 'Abrir site': 'Open website', 'Rodar comando': 'Run command', 'OBS Studio': 'OBS Studio', 'ShareVision (tela na TV)': 'ShareVision (screen to TV)',
    'Transmitir / parar (liga/desliga)': 'Stream / stop (toggle)', 'Transmitir pra TV': 'Stream to TV', 'Parar a transmissão': 'Stop streaming',
    'Nome da TV (opcional)': 'TV name (optional)', 'em branco = a última TV usada': 'blank = last TV used',
    'Precisa do ShareVision instalado no PC (github.com/CaioDamascenoLK/sharevision). Dica: use o ícone "TV".': 'Needs ShareVision installed on the PC (github.com/CaioDamascenoLK/sharevision). Tip: use the "TV" icon.',
    'Ir para página': 'Go to page', 'Abrir pasta': 'Open folder', 'Macro (várias ações em sequência)': 'Macro (several actions in a row)',
    'Apagar / acender a tela': 'Screen off / on', 'Modo touchpad (a tela vira mouse)': 'Touchpad mode (the screen becomes a mouse)', 'Esperar um tempo': 'Wait',
    'Essa ação por enquanto só funciona no Windows.': 'This action only works on Windows for now.',
    'Tecla': 'Key', 'Play / Pause': 'Play / Pause', 'Próxima faixa': 'Next track', 'Faixa anterior': 'Previous track', 'Parar': 'Stop',
    'Volume +': 'Volume +', 'Volume -': 'Volume -', 'Mudo': 'Mute',
    'Atalho': 'Shortcut', 'Gravar': 'Record', 'Aperte o atalho…': 'Press the shortcut…',
    'Clique em Gravar e aperte a combinação. Ou escreva: ctrl, shift, alt, win, f1..f24, enter, esc, tab, space, up/down/left/right, letras e números.': 'Click Record and press the combination. Or type it: ctrl, shift, alt, win, f1..f24, enter, esc, tab, space, up/down/left/right, letters and numbers.',
    'Texto que vai ser digitado': 'Text to type', 'Quebra de linha vira Enter.': 'Line breaks become Enter.',
    'Link': 'Link', 'Comando': 'Command', 'Roda no terminal, escondido. Ex: "code", "start spotify:", "shutdown /s /t 60".': 'Runs hidden in a terminal. e.g. "code", "start spotify:", "shutdown /s /t 60".',
    'Programa, atalho (.lnk) ou arquivo': 'Program, shortcut (.lnk) or file', 'Procurar': 'Browse', 'Argumentos (opcional)': 'Arguments (optional)',
    'O que fazer no OBS': 'What to do in OBS', 'Gravar (liga/desliga)': 'Record (toggle)', 'Transmitir (liga/desliga)': 'Stream (toggle)', 'Trocar de cena': 'Switch scene',
    'Mutar fonte de áudio': 'Mute audio source', 'Salvar replay': 'Save replay', 'Nome da cena (igual ao OBS)': 'Scene name (same as in OBS)',
    'Nome da fonte de áudio (igual ao OBS)': 'Audio source name (same as in OBS)', 'Ative a conexão com o OBS na aba Configurações.': 'Turn on the OBS connection in the Settings tab.',
    'Botões do OBS acendem sozinhos quando está gravando, ao vivo, na cena certa ou mutado.': 'OBS buttons light up by themselves while recording, live, on the right scene or muted.',
    'Página': 'Page', 'Pasta': 'Folder', 'Criar uma pasta': 'Create a folder', 'Ainda não tem pasta. Crie uma e depois coloque botões nela.': 'No folders yet. Create one and then put buttons in it.',
    'Apaga a tela do deck na hora. Toque em qualquer lugar pra acender de novo.': 'Turns the deck screen off right away. Tap anywhere to turn it back on.',
    'A tela inteira vira touchpad: arraste pra mexer o mouse, toque rápido = clique, segurar = clique direito, faixa da direita = rolar. "sair" no canto de cima volta pros botões.': 'The whole screen becomes a touchpad: drag to move the mouse, quick tap = click, hold = right click, right strip = scroll. "exit" at the top goes back to the buttons.',
    'Esperar (milissegundos)': 'Wait (milliseconds)', '1000 = 1 segundo': '1000 = 1 second',
    'Passos (rodam em ordem)': 'Steps (run in order)', '+ Adicionar passo': '+ Add step', 'Subir': 'Move up', 'Descer': 'Move down', 'Tirar': 'Remove',
    'Ex: abrir o OBS → esperar 3000 ms → OBS: trocar de cena → atalho ctrl+shift+m.': 'e.g. open OBS → wait 3000 ms → OBS: switch scene → shortcut ctrl+shift+m.',
    ' Segurar repete (bom pra volume: segura e vai baixando)': ' Hold to repeat (great for volume: hold and it keeps going)',
    ' Acende/apaga a cada toque (bom pra mudo, mic...)': ' Toggles a light on each tap (great for mute, mic...)',
    'Testar': 'Test', 'Limpar botão': 'Clear button', 'Levar pra outra página': 'Send to another page', 'Mover': 'Move', 'Duplicar': 'Duplicate',
    'Ou arraste o botão até a aba da página (segure em cima da aba pra abrir e escolher o lugar).': 'Or drag the button onto the page tab (hold over the tab to open it and pick the spot).',
    // cartão da página
    'Nome da pasta': 'Folder name', 'Abra a pasta com um botão "Abrir pasta". No deck, a seta da esquerda volta.': 'Open the folder with an "Open folder" button. On the deck, the left arrow goes back.',
    'Abrir sozinha quando eu estiver usando': 'Open by itself when I am using', 'Pegar o programa em foco': 'Grab the focused program',
    'Nome do programa, como aparece no Gerenciador de Tarefas (sem .exe). Quando você sai dele, o deck volta pra onde estava.': 'Program name as shown in Task Manager (without .exe). When you leave it, the deck goes back to where it was.',
    'Não deu tempo de trocar de programa. Tente de novo.': 'Not enough time to switch programs. Try again.', 'Só funciona no Windows por enquanto': 'Only works on Windows for now',
    // configurações
    'Tela': 'Screen', 'Orientação': 'Orientation', 'Deitada (3 x 2)': 'Landscape (3 x 2)', 'Deitada, de cabeça pra baixo (3 x 2)': 'Landscape, upside down (3 x 2)',
    'Em pé (2 x 3)': 'Portrait (2 x 3)', 'Em pé, de cabeça pra baixo (2 x 3)': 'Portrait, upside down (2 x 3)',
    'Dica: na própria tela, segure o meio da barra de cima por 1,5 s pra girar 180°.': 'Tip: on the screen itself, hold the middle of the top bar for 1.5 s to rotate 180°.',
    'Brilho': 'Brightness', 'A luz de fundo desses shields não é controlável pelo Arduino, então o deck desenha tudo mais escuro.': 'The backlight of these shields cannot be controlled by the Arduino, so the deck draws everything darker.',
    'Apagar a tela depois de': 'Turn the screen off after', 'Nunca': 'Never', '1 minuto sem tocar': '1 minute without touch', '2 minutos': '2 minutes',
    '5 minutos': '5 minutes', '10 minutos': '10 minutes', '30 minutos': '30 minutes', '1 hora': '1 hour',
    'Barra de cima mostra': 'Top bar shows', 'Um texto meu': 'My own text', 'Só "DeckFriend"': 'Just "DeckFriend"', 'Texto (sem acento, até 23 letras)': 'Text (no accents, up to 23 characters)',
    'Notificações no deck': 'Notifications on the deck',
    'Quando chega notificação no Windows (aquela do canto da tela), o deck pisca e mostra na barra de cima. Toque na barra pra dispensar.': 'When a Windows notification arrives (the one in the corner of the screen), the deck flashes and shows it on the top bar. Tap the bar to dismiss.',
    'Mostrar notificações no deck': 'Show notifications on the deck', 'De quais apps (vazio = todos)': 'From which apps (empty = all)',
    'Se não aparecer nada: confira se o app está mandando notificação pro Windows (no Discord, só chega quando a janela dele não está em foco).': 'If nothing shows up: check that the app is sending notifications to Windows (Discord only does it when its window is not focused).',
    'Notificações no deck só funcionam no Windows': 'Deck notifications only work on Windows',
    'Touchpad': 'Touchpad', 'Velocidade do mouse': 'Mouse speed',
    'No OBS: Ferramentas > Configurações do servidor WebSocket > ativar. Copie a senha de lá.': 'In OBS: Tools > WebSocket Server Settings > enable. Copy the password from there.',
    'Conectar ao OBS': 'Connect to OBS', 'Endereço': 'Address', 'Senha': 'Password', 'desligado': 'off', 'conectando…': 'connecting…', 'conectado': 'connected',
    'senha errada': 'wrong password', 'caiu, tentando de novo…': 'dropped, retrying…', 'OBS fechado?': 'OBS closed?', 'endereço inválido': 'invalid address',
    'App': 'App', 'Abrir junto com o Windows': 'Start with Windows', 'Começar escondido na bandeja': 'Start hidden in the tray',
    'Fechar a janela não fecha o DeckFriend: ele fica na bandeja (perto do relógio). Pra sair de vez, clique com o direito no ícone.': 'Closing the window does not quit DeckFriend: it stays in the tray (near the clock). To quit, right-click the icon.',
    'Idioma / Language': 'Language / Idioma',
    'Firmware do UNO': 'UNO firmware',
    'O app grava o firmware no UNO sozinho: baixa o que precisa na primeira vez (arduino-cli, pacote do UNO e bibliotecas da tela), compila e envia. Não precisa abrir a Arduino IDE.': 'The app flashes the firmware to the UNO by itself: the first time it downloads what it needs (arduino-cli, the UNO package and the screen libraries), compiles and uploads. No need to open the Arduino IDE.',
    'Gravar firmware no UNO': 'Flash firmware to the UNO', 'Gravando…': 'Flashing…', 'gravando…': 'flashing…', 'Prefiro gravar eu mesmo': 'I would rather flash it myself',
    'Salvar como .txt': 'Save as .txt', 'Copiar código': 'Copy code', 'Firmware salvo!': 'Firmware saved!', 'Firmware gravado!': 'Firmware flashed!',
    'Código copiado. Cole na IDE e grave no UNO.': 'Code copied. Paste it into the IDE and upload it to the UNO.',
    'Atualizações': 'Updates', 'O DeckFriend procura versão nova sozinho e baixa em segundo plano.': 'DeckFriend checks for new versions by itself and downloads them in the background.',
    'Procurar agora': 'Check now', 'Reiniciar e atualizar': 'Restart and update', 'Procurando versão nova…': 'Checking for a new version…', 'Você está na versão mais nova.': 'You are on the latest version.',
    'Não consegui procurar atualização agora (sem internet?).': 'Could not check for updates right now (no internet?).',
    'Atualização automática só funciona no app instalado (não no npm start).': 'Auto-update only works in the installed app (not with npm start).',
    'Atualizar o deck': 'Update the deck',
    // ícones (dicas)
    'Nenhum': 'None', 'Play/Pause': 'Play/Pause', 'Próxima': 'Next', 'Anterior': 'Previous', 'Microfone': 'Microphone', 'Mic desligado': 'Mic off',
    'Ao vivo': 'Live', 'Cena': 'Scene', 'Site': 'Website', 'Pasta / programa': 'Folder / program', 'Jogo': 'Game', 'Código': 'Code', 'Fone': 'Headset',
    'Raio (macro)': 'Bolt (macro)', 'Desligar': 'Power', 'Chat': 'Chat', 'Terminal': 'Terminal', 'Câmera / print': 'Camera / screenshot', 'Música': 'Music',
    // mensagens
    'Isso não é uma imagem': 'That is not an image', 'Imagem grande demais (máximo 4 MB)': 'Image too large (4 MB max)', 'Não consegui abrir essa imagem': 'Could not open that image',
    'Não consegui ler o arquivo': 'Could not read the file', 'Esse computador não consegue animar o GIF: vai só o primeiro quadro.': 'This computer cannot animate the GIF: only the first frame will be used.',
    'OBS desconectado': 'OBS disconnected', 'OBS não está conectado': 'OBS is not connected', 'OBS não respondeu': 'OBS did not respond',
    'Nada tocando': 'Nothing playing', 'toque pra rolar': 'tap to roll', 'o Windows não liberou o som': 'Windows did not allow the audio',
    'UNO desconectado': 'UNO disconnected', 'Firmware gravado no deck': 'Firmware flashed to the deck', 'Saiu do touchpad': 'Left touchpad mode',
    'Porta ocupada. Feche o monitor serial da Arduino IDE/unoFriend.': 'Port busy. Close the serial monitor of the Arduino IDE/unoFriend.',
    'O UNO está com pouca RAM livre; se travar, me avise.': 'The UNO is low on free RAM; let me know if it freezes.',
    'O deck parou de responder; reenviando a configuração…': 'The deck stopped responding; resending the configuration…'
  };

  // frases com partes variáveis
  const PATTERNS = [
    [/^Botão (\d+) · (.+)$/, m => `Button ${m[1]} · ${tr(m[2])}`],
    [/^Página (\d+)$/, m => `Page ${m[1]}`],
    [/^Pasta (\d+)$/, m => `Folder ${m[1]}`],
    [/^📁 (.+)$/, m => '📁 ' + tr(m[1])],
    [/^(.+) \(cheia\)$/, m => tr(m[1]) + ' (full)'],
    [/^(.+) está cheia\. Segure em cima da aba pra abrir e solte em cima de um botão pra trocar\.$/, m => `${tr(m[1])} is full. Hold over the tab to open it and drop onto a button to swap.`],
    [/^(.+) está cheia$/, m => `${tr(m[1])} is full`],
    [/^Movido para (.+)$/, m => `Moved to ${tr(m[1])}`],
    [/^Duplicado para (.+)$/, m => `Duplicated to ${tr(m[1])}`],
    [/^Apagar "(.+)" e os botões dela\?$/, m => `Delete "${tr(m[1])}" and its buttons?`],
    [/^"(.+)" adicionado$/, m => `"${m[1]}" added`],
    [/^Clique no programa… (\d)$/, m => `Click the program… ${m[1]}`],
    [/^A versão (.+) do DeckFriend está pronta\.$/, m => `DeckFriend ${m[1]} is ready.`],
    [/^A versão (.+) está pronta pra instalar\.$/, m => `Version ${m[1]} is ready to install.`],
    [/^Baixando a versão (.*)… (\d+)%$/, m => `Downloading version ${m[1]}… ${m[2]}%`],
    [/^Tem firmware novo pro deck \(versão (\d+); o UNO está com a (\d+)\)\.$/, m => `New firmware for the deck (version ${m[1]}; the UNO has ${m[2]}).`],
    [/^app tem a v(.+)$/, m => `app has v${m[1]}`],
    [/^deck v(\d+), tem v(\d+)$/, m => `deck v${m[1]}, v${m[2]} available`],
    [/^v(\d+) em dia$/, m => `v${m[1]} up to date`],
    [/^Conectado em (.+?) · tela (.+)$/, m => `Connected on ${m[1]} · screen ${m[2]}`],
    [/^Conectado em (.+)$/, m => `Connected on ${m[1]}`],
    [/^Visualizador: não consegui capturar o som do PC \((.*)\)$/, m => `Visualizer: could not capture the PC audio (${tr(m[1])})`],
    [/^GIF: (\d+) quadros\/s · (\d+) bytes\/quadro(?: · (\d+) GIFs)?$/, m => `GIF: ${m[1]} fps · ${m[2]} bytes/frame${m[3] ? ' · ' + m[3] + ' GIFs' : ''}`],
    [/^Botão (\d+) da página (\d+)$/, m => `Button ${m[1]} of page ${m[2]}`],
    [/^Apertou: (.+?)( \(segurando repete\))?$/, m => `Pressed: ${m[1]}${m[2] ? ' (holding repeats)' : ''}`],
    [/^Testou: (.+)$/, m => `Tested: ${m[1]}`],
    [/^Rolou d(\d+): (\d+)$/, m => `Rolled d${m[1]}: ${m[2]}`],
    [/^Testou d(\d+): (\d+)$/, m => `Tested d${m[1]}: ${m[2]}`],
    [/^Abrindo (.+)… \(o UNO reinicia quando a porta abre\)$/, m => `Opening ${m[1]}… (the UNO restarts when the port opens)`],
    [/^Conectado ao UNO em (.+)$/, m => `Connected to the UNO on ${m[1]}`],
    [/^Baixando o DeckFriend (.+)…$/, m => `Downloading DeckFriend ${m[1]}…`],
    [/^DeckFriend (.+) pronto\. Reinicie pra usar\.$/, m => `DeckFriend ${m[1]} ready. Restart to use it.`],
    [/^O deck está com o firmware (\d+); tem o (\d+) pra gravar\.$/, m => `The deck has firmware ${m[1]}; version ${m[2]} is available to flash.`],
    [/^Deck: firmware (\d+), (\d+) baud, (\d+) bytes de RAM livre(?:, tela (.+))?$/, m => `Deck: firmware ${m[1]}, ${m[2]} baud, ${m[3]} bytes of free RAM${m[4] ? ', screen ' + m[4] : ''}`],
    [/^Teclado: (.+)$/, m => `Keyboard: ${m[1]}`],
    [/^Comando falhou: (.+)$/, m => `Command failed: ${m[1]}`],
    [/^Gravar firmware: (.+)$/, m => `Flash firmware: ${frag(m[1])}`],
    [/^Não consegui abrir a porta: (.+)$/, m => `Could not open the port: ${m[1]}`],
    [/^Notificações: não consegui ler as notificações do Windows \((.*)\)$/, m => `Notifications: could not read Windows notifications (${m[1]})`]
  ];

  // trechos (mensagens de erro e o registro da gravação, que vem tudo num texto só)
  const FRAGS = [
    ['O deck vai sumir e voltar algumas vezes enquanto grava. É normal!', 'The deck will disappear and come back a few times while flashing. That is normal!'],
    ['Baixando o arduino-cli (só na primeira vez, uns 30 MB)…', 'Downloading arduino-cli (first time only, about 30 MB)…'],
    ['Instalando o pacote do Arduino UNO (só na primeira vez)…', 'Installing the Arduino UNO package (first time only)…'],
    ['Conferindo as bibliotecas da tela…', 'Checking the screen libraries…'],
    ['Compilando e gravando em ', 'Compiling and flashing to '],
    ['✔ Pronto! O deck vai reiniciar e reconectar.', '✔ Done! The deck will restart and reconnect.'],
    ['O UNO não respondeu. Confira o cabo e se a porta está certa.', 'The UNO did not respond. Check the cable and that the port is right.'],
    ['A porta está ocupada. Feche a Arduino IDE ou outro monitor serial.', 'The port is busy. Close the Arduino IDE or any other serial monitor.'],
    ['A gravação falhou. Veja o registro acima.', 'Flashing failed. See the log above.'],
    ['Não achei o UNO. Conecte no USB (ou escolha a porta lá em cima) e tente de novo.', 'Could not find the UNO. Plug it into USB (or choose the port at the top) and try again.'],
    ['Não consegui instalar o pacote do Arduino UNO', 'Could not install the Arduino UNO package'],
    ['Não consegui instalar as bibliotecas', 'Could not install the libraries'],
    ['Não consegui extrair o arduino-cli', 'Could not extract arduino-cli'],
    ['O link precisa começar com http:// ou https://', 'The link must start with http:// or https://'],
    ['Escolha o programa ou arquivo', 'Choose the program or file'],
    ['Comando vazio', 'Empty command'],
    ['Essa pasta não existe mais', 'That folder no longer exists'],
    ['Essa página não existe mais', 'That page no longer exists'],
    ['O touchpad por enquanto só funciona no Windows', 'The touchpad only works on Windows for now'],
    ['Atalhos de teclado só funcionam no Windows por enquanto', 'Keyboard shortcuts only work on Windows for now'],
    ['Digitar texto só funciona no Windows por enquanto', 'Typing text only works on Windows for now'],
    ['Tecla desconhecida', 'Unknown key'],
    ['Atalho vazio', 'Empty shortcut'],
    ['OBS: ', 'OBS: '],
    ['sem resposta', 'no answer']
  ];

  let lang = 'pt';
  function frag(t) { for (const [a, b] of FRAGS) if (t.includes(a)) t = t.split(a).join(b); return t; }
  function tr(t) {
    if (lang !== 'en' || t == null) return t;
    const s = String(t);
    const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
    const core = s.trim();
    if (!core) return s;
    if (EN[core] != null) return lead + EN[core] + trail;
    if (EN[s] != null) return EN[s];
    for (const [re, fn] of PATTERNS) { const m = core.match(re); if (m) return lead + fn(m) + trail; }
    return frag(s);
  }

  // não traduz o que é do usuário: nomes nos botões da prévia, campos de texto
  const SKIP = 'input, textarea, .cell, .lbl, .flabel';
  function translateText(node) {
    const p = node.parentElement;
    if (!p || p.closest(SKIP) || p.closest('script,style')) return;
    const v = node.nodeValue;
    const t = tr(v);
    if (t !== v) node.nodeValue = t;
  }
  function translateEl(el) {
    if (el.nodeType !== 1 || el.closest('.cell')) return;
    for (const a of ['placeholder', 'title']) {
      if (el.hasAttribute && el.hasAttribute(a)) { const v = el.getAttribute(a); const t = tr(v); if (t !== v) el.setAttribute(a, t); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { translateText(root); return; }
    if (root.nodeType !== 1) return;
    translateEl(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) { if (n.nodeType === 3) translateText(n); else translateEl(n); }
  }
  let obs = null;
  function setLang(l) {
    lang = l === 'en' ? 'en' : 'pt';
    document.documentElement.lang = lang === 'en' ? 'en' : 'pt-BR';
    if (lang !== 'en') return;
    walk(document.body);
    if (obs) return;
    obs = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') translateText(m.target);
        else if (m.type === 'attributes') translateEl(m.target);
        else m.addedNodes.forEach(walk);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
    const conf = window.confirm.bind(window);
    window.confirm = msg => conf(tr(msg));
  }
  return { setLang, tr, get lang() { return lang; } };
})();
