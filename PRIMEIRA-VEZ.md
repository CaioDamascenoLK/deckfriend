# Configurar as atualizações automáticas (uma vez só)

Depois disso, toda versão nova chega sozinha no seu PC, e o firmware do UNO se atualiza com um clique.

## O que você precisa
- Conta no GitHub
- [Git](https://git-scm.com) instalado
- [Node.js](https://nodejs.org) instalado

## 1. Criar o repositório
No GitHub, crie um repositório **público** chamado `deckfriend` (sem README, vazio).
> Precisa ser público: o app instalado baixa as atualizações de lá sem senha.

## 2. Subir o projeto
Abra um terminal na pasta `deckfriend` e rode (troque SEU_USUARIO):

```
git init
git add .
git commit -m "DeckFriend v0.3.0"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/deckfriend.git
git push -u origin main
```

## 3. Lançar a primeira versão
É automático: sempre que o `package.json` muda na `main` com uma versão que ainda não tem release, o GitHub gera e publica.
No GitHub, aba **Actions**, aparece "Lançar versão" rodando. Em uns 5 minutos, a aba **Releases** tem o `DeckFriend-Setup-0.3.0.exe`.

Baixe e instale esse `.exe` **uma vez**. O Windows pode mostrar "O Windows protegeu o computador" (o app não tem assinatura paga): clique em **Mais informações > Executar assim mesmo**.

## 4. Gravar o firmware
Abra o DeckFriend, vá em **Configurações > Firmware do UNO > Gravar firmware no UNO**. Na primeira vez ele baixa o que precisa (demora alguns minutos); depois é rápido.

---

## Daqui pra frente
Quando eu te mandar uma versão nova:
1. Copie os arquivos novos por cima dos da pasta `deckfriend`.
2. Rode:
```
git add .
git commit -m "o que mudou"
npm run lancar
```
O `npm run lancar` sobe o número da versão (0.3.0 → 0.3.1) e manda pro GitHub. O GitHub gera o instalador, e o DeckFriend aberto no seu PC baixa sozinho e mostra **"Reiniciar e atualizar"**.

Se a versão nova tiver firmware novo, aparece a faixa **"Tem firmware novo pro deck"**: um clique e ele grava.

Pra versão maior (0.3 → 0.4), troque o número no `package.json` na mão e faça commit + push.

> Com o Claude conectado ao seu GitHub, ele faz tudo isso por você: só pedir.
