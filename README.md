<p align="center">
  <img src="docs/icone.png" width="112" height="112" alt="Ícone do Vozcrita">
</p>

<h1 align="center">Vozcrita</h1>

<p align="center">
  Você fala, ele escreve. Ditado por voz de código aberto para o computador.<br>
  A transcrição roda na sua máquina: o áudio não sai dela e não é guardado.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/vers%C3%A3o-0.1.0-D92D20?labelColor=262626" alt="Versão 0.1.0">
  <a href="https://github.com/lineuxyz/vozcrita/actions/workflows/build.yml"><img src="https://img.shields.io/github/actions/workflow/status/lineuxyz/vozcrita/build.yml?branch=main&label=testes&labelColor=262626" alt="Testes"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-3da639?labelColor=262626" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/testado%20em-macOS%20(Apple%20Silicon)-262626" alt="Testado em macOS com Apple Silicon">
</p>

<p align="center">
  <a href="#como-funciona">Como funciona</a>
  &nbsp;·&nbsp;
  <a href="docs/ARQUITETURA.md">Arquitetura</a>
  &nbsp;·&nbsp;
  <a href="#estado-atual">Estado atual</a>
  &nbsp;·&nbsp;
  <a href="#instalar">Instalar</a>
  &nbsp;·&nbsp;
  <a href="#rodar-a-partir-do-código">Como rodar</a>
  &nbsp;·&nbsp;
  <a href="#english-quick-start">English</a>
</p>

<p align="center">
  <img src="docs/demo.gif" width="820" alt="Um ditado do começo ao fim: o atalho, a fala virando texto, a pausa, a retomada e o texto salvo">
</p>

## O que o Vozcrita faz

- **Escreve o que você fala.** Aperte o atalho (`⌘ ⇧ Espaço` no macOS, `Ctrl + Shift + Espaço` no Windows e no Linux), fale, aperte de novo. O texto aparece enquanto você fala, com a pontuação que o Whisper der, e vai para a área de transferência quando você termina.
- **Pausa sem encerrar.** Dá para pausar uma gravação e retomar depois. O que for dito durante a pausa não entra no texto, e o que vem depois começa um parágrafo novo.
- **Guarda tudo em um histórico com busca.** Cada ditado fica salvo no próprio aplicativo. Só o texto: o áudio não vai para o disco.
- **Fica à mão.** Um ícone na barra de menus do macOS (na bandeja, no Windows e no Linux) deixa começar, pausar e terminar uma gravação sem ir até a janela. Ao começar um ditado, ela aparece sem tirar o foco do aplicativo em uso.
- **Funciona sem conta e sem internet.** O reconhecimento de fala é local. A internet só é usada para baixar o modelo de voz, uma vez.
- **Acompanha reuniões.** Quando outro aplicativo abre o microfone (Zoom, Teams, Meet no navegador, Slack, Discord e outros), o Vozcrita pergunta se você quer gravar e, no fim, monta as notas. Esta parte ainda não foi testada em uma chamada real; veja o [estado atual](#estado-atual).

<table>
  <tr>
    <td align="center"><img src="docs/ditado.png" alt="Um ditado em andamento, com o texto na tela e a barra de gravação embaixo"><br><b>Ditando</b></td>
    <td align="center"><img src="docs/pausa.png" alt="O mesmo ditado em pausa, com o botão Retomar"><br><b>Em pausa</b></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/resultado.png" alt="O ditado salvo no histórico, com o botão Copiar texto"><br><b>Salvo no histórico</b></td>
    <td align="center"><img src="docs/escuro.png" alt="A tela de ditado no tema escuro"><br><b>Tema escuro</b></td>
  </tr>
</table>

## Como funciona

```mermaid
flowchart TD
    voz([Sua voz]) --> captura[Captura a 16 kHz]
    captura --> corte[Corte por silêncio: um trecho por frase]
    corte --> whisper[Whisper, no seu computador]
    whisper --> pausas[Parágrafos pelas pausas]
    pausas --> chave{Chave da API<br>cadastrada?}
    chave -- não --> historico[(Histórico em SQLite)]
    chave -- sim --> claude[Claude formata o texto]
    claude --> historico
    historico --> copia([Área de transferência])
```

1. **Captura.** A interface abre o microfone e mede o volume de cada instante do áudio.
2. **Corte.** Quando você faz 0,6 s de silêncio, o trecho que acabou de falar é fechado e enviado para transcrição. Por isso o texto aparece aos poucos, frase a frase.
3. **Transcrição.** O [whisper.cpp](https://github.com/ggerganov/whisper.cpp) transforma cada trecho em texto, dentro do aplicativo. **O áudio nunca sai do computador** e é descartado em seguida.
4. **Parágrafos.** O Vozcrita mede o silêncio entre os trechos. Uma pausa de 1,5 s ou mais vira um parágrafo novo.
5. **Formatação (opcional).** O Whisper acerta as palavras, mas pontua pouco. Se você cadastrar uma chave da API da Anthropic (ou se a variável de ambiente `ANTHROPIC_API_KEY` estiver definida), o Vozcrita envia o texto (não o áudio) com as pausas marcadas para o Claude, que devolve a versão formatada. Nas reuniões, o Claude recebe o diálogo (quem falou e quando) e devolve um título e as notas.
6. **Histórico.** O texto é salvo em um banco SQLite na pasta de dados do aplicativo e, nos ditados, copiado para a área de transferência (dá para desligar nos ajustes).

Sem chave, o aplicativo continua funcionando: você fica com a transcrição do Whisper, separada em parágrafos pelas pausas, sem a etapa de formatação e sem as notas de reunião.

| Etapa                       | Onde roda         | Precisa de internet                    |
| --------------------------- | ----------------- | -------------------------------------- |
| Captura e corte do áudio    | No seu computador | Não                                    |
| Transcrição (Whisper)       | No seu computador | Só para baixar o modelo, uma única vez |
| Formatação e notas (Claude) | API da Anthropic  | Sim, e só se você cadastrar uma chave  |

O desenho completo, com os processos, os canais entre eles, o banco de dados e as decisões de segurança, está em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

### Modelos de voz

Na primeira abertura o aplicativo pede para baixar o modelo. Ele vem de `huggingface.co/ggerganov/whisper.cpp` e é conferido por SHA-256. Trocar de modelo nos ajustes baixa o novo.

| Modelo                  | Tamanho | Para quê                            |
| ----------------------- | ------- | ----------------------------------- |
| Large v3 Turbo (padrão) | 574 MB  | Melhor qualidade                    |
| Small                   | 264 MB  | Máquinas mais modestas              |
| Base                    | 82 MB   | Mais rápido, erra mais em português |

<p align="center">
  <img src="docs/ajustes.png" width="760" alt="Os ajustes: idioma falado e modelo de voz, cada opção com uma frase que diz para que ela serve">
</p>

### Privacidade

- O banco de dados (`vozcrita.db`, que também guarda a chave cifrada) e os modelos ficam na pasta de dados do aplicativo, no seu usuário. Há ainda um arquivo de log (`vozcrita.log`), com mensagens de erro, na pasta de logs do sistema.
- A chave da API é cifrada com o cofre do sistema (Keychain no macOS, DPAPI no Windows, libsecret no Linux). Se o sistema não oferecer um cofre, o Vozcrita se recusa a guardar a chave.
- A detecção de reuniões só observa _quais aplicativos estão com o microfone aberto_. Nada é gravado sem você confirmar.
- Não há conta, telemetria nem atualização automática.

## Estado atual

O Vozcrita está na versão 0.1.0. É um projeto novo: o que está abaixo separa o que foi de fato exercitado do que só existe no código.

**Verificado, em macOS com Apple Silicon:**

- Ditado de ponta a ponta, por teste automatizado: uma frase falada por voz sintetizada entra como microfone, o modelo Base transcreve, o texto é salvo no histórico e copiado.
- Download do modelo pelo próprio aplicativo, com conferência do SHA-256.
- Histórico, busca e ajustes, que sobrevivem a reiniciar o aplicativo.
- Pausar e retomar. O teste de ponta a ponta cobre o relógio parado na pausa e a retomada, pela janela e pelo comando da bandeja. Em uma gravação feita à mão, o que foi falado na pausa não apareceu no texto e o que veio depois começou um parágrafo novo.
- O ícone da barra de menus: o menu muda conforme o estado (pronto, gravando, em pausa) e os itens começam, pausam e terminam a gravação e encerram o aplicativo. Conferido pelo processo do aplicativo, também na versão empacotada; a aparência na barra não foi fotografada.
- A interface nos temas claro e escuro, com a janela de 820 a 1680 pixels de largura.
- O aplicativo empacotado (assinatura "ad hoc", veja abaixo) abre, faz um ditado completo e encerra.
- O `.dmg` do release `v0.1.0`, baixado e conferido por SHA-256, instalado em Aplicativos: abre, mostra o histórico que já existia e transcreve um ditado na tela. Terminar o ditado (salvar e copiar) não foi repetido nessa cópia.
- O utilitário de detecção de reuniões enxerga outro programa abrindo o microfone.

**Ainda não verificado:**

- **Formatação e notas com o Claude.** O código foi escrito seguindo a documentação da API e é coberto por testes com um modelo simulado, mas nunca rodou com uma chave de verdade.
- **Modo reunião de ponta a ponta.** O aviso de reunião e a captura do áudio do computador não foram testados em uma chamada real.
- **Modelos Large v3 Turbo e Small.** Só o Base foi usado nos testes; ele erra mais em português do que os maiores devem errar.
- **Windows e Linux.** O código tem os caminhos para os dois (captura de áudio do sistema, detecção de reuniões, ícone na bandeja, instaladores), mas nenhum foi executado em uma máquina real. No Linux, o ícone da bandeja depende do ambiente gráfico; se ele não existir, o aplicativo segue funcionando sem ele.
- **Instaladores do Windows e do Linux.** O instalador do Windows e o AppImage são gerados pela CI e estão no release, mas nunca foram abertos.
- **Abrir o `.dmg` baixado pelo navegador.** O teste baixou o arquivo pela linha de comando, que não aplica a quarentena do macOS. O aviso do Gatekeeper e o caminho para liberá-lo não foram exercitados.

Outros pontos a saber:

- **Sem assinatura de desenvolvedor.** O app para macOS é assinado apenas "ad hoc", sem certificado da Apple, e o macOS bloqueia a primeira abertura de quem baixa pelo navegador. A liberação fica em Ajustes do Sistema → Privacidade e Segurança → _Abrir Mesmo Assim_ (até o macOS 14, clique direito → _Abrir_). No Windows, o SmartScreen vai avisar.
- **Aceleração por GPU** só via Metal, no Apple Silicon. Nos outros sistemas a transcrição usa a CPU.

Limitações conhecidas:

- O texto é copiado, não colado: depois de ditar, cole com `⌘V`/`Ctrl+V`.
- Durante a pausa o Vozcrita não ouve nem guarda nada, mas o microfone continua aberto: o indicador de microfone do sistema fica aceso até a gravação terminar.
- A janela não fica menor que 820 × 520 pixels.
- A lista do histórico mostra os 50 itens mais recentes; os mais antigos aparecem pela busca.
- No macOS, a detecção de reuniões precisa do macOS 14.2 ou mais novo.
- A separação das falas usa a energia do áudio, não um modelo de detecção de voz. Em ambiente muito barulhento, o corte das frases piora.
- Em reuniões, o Vozcrita distingue "você" (microfone) de "participantes" (áudio do computador); não identifica cada pessoa.
- Se a transcrição for mais lenta que a fala (modelo grande em máquina modesta), o áudio à espera fica na memória até ser transcrito; uma reunião longa pode usar bastante memória.

## Instalar

Os instaladores da versão 0.1.0 estão na [página do release](https://github.com/lineuxyz/vozcrita/releases/latest).

| Sistema               | Arquivo                          | Situação                     |
| --------------------- | -------------------------------- | ---------------------------- |
| macOS (Apple Silicon) | `vozcrita-0.1.0-arm64.dmg`       | Instalado e aberto em um Mac |
| Windows               | `vozcrita-0.1.0-setup.exe`       | Gerado pela CI, nunca aberto |
| Linux (x86_64)        | `vozcrita-0.1.0-x86_64.AppImage` | Gerado pela CI, nunca aberto |

Nenhum deles tem assinatura de desenvolvedor; veja "Outros pontos a saber", acima. O aplicativo não se atualiza sozinho.

## Rodar a partir do código

Para rodar sem instalador ou mexer no código.

Requisitos: Node.js 24 e, no macOS, as ferramentas de linha de comando do Xcode (para compilar o pequeno utilitário que detecta quem está usando o microfone).

```bash
git clone https://github.com/lineuxyz/vozcrita.git
```

```bash
cd vozcrita && npm install
```

```bash
npm run dev
```

Na primeira abertura o aplicativo oferece baixar um modelo de voz. No macOS, a permissão do microfone é pedida na primeira gravação.

## Desenvolvimento

| Comando                 | O que faz                                              |
| ----------------------- | ------------------------------------------------------ |
| `npm test`              | Testes unitários (Vitest)                              |
| `npm run test:coverage` | Testes com relatório de cobertura                      |
| `npm run test:e2e`      | Compila e roda os testes de ponta a ponta (Playwright) |
| `npm run lint`          | ESLint                                                 |
| `npm run format`        | Prettier, em todos os arquivos                         |
| `npm run typecheck`     | TypeScript, processo principal e interface             |
| `npm run build:mac`     | Gera o `.dmg` (também `build:win` e `build:linux`)     |
| `npm run build:icons`   | Refaz os ícones a partir de `build/icon.svg` (macOS)   |

Cada instalador precisa ser gerado no próprio sistema, porque a biblioteca de fala é nativa. O workflow em `.github/workflows/build.yml` roda o lint, a checagem de tipos e os testes a cada envio; quando uma tag `v*` é enviada, ele também gera os instaladores nos três sistemas e os deixa em um rascunho de release.

### Organização do código

```
src/
  shared/     tipos, validação (zod), corte do áudio e marcação de pausas
  main/       processo principal do Electron
    speech/     download dos modelos e transcrição (whisper.cpp)
    polish/     chamadas ao Claude: formatação e notas de reunião
    session/    uma gravação, do primeiro trecho de áudio ao texto salvo
    meeting/    detecção de quem está usando o microfone
    storage/    SQLite: transcrições, ajustes e a chave cifrada
    ipc/        canais entre a interface e o processo principal
    app/        janela, atalho global, ícone da bandeja, permissões de mídia
  preload/    a ponte `window.vozcrita`, única porta da interface para o sistema
  renderer/   interface em React
native/       utilitário em Swift para o macOS
e2e/          testes de ponta a ponta
```

O porquê de cada parte está em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Projeto irmão

O [Margem](https://github.com/lineuxyz/margem) é um editor de Markdown de código aberto, feito junto com o Vozcrita e com o mesmo princípio: roda no seu computador, sem conta e sem telemetria. O que você dita no Vozcrita pode ser colado e organizado nele.

## English quick start

Vozcrita is an open source dictation app for the desktop. Speech recognition runs on your own machine with [whisper.cpp](https://github.com/ggerganov/whisper.cpp): the audio never leaves the computer and is not stored. Optionally, with your own Anthropic API key, the text (never the audio) is sent to Claude to be punctuated and formatted.

The interface is in Portuguese. Version 0.1.0 has only been tested on macOS with Apple Silicon; the Windows and Linux code paths exist but have not been run on real machines. Installers for the three systems are on the [release page](https://github.com/lineuxyz/vozcrita/releases/latest); only the macOS one has been installed and opened, and none is signed with a developer certificate.

```bash
git clone https://github.com/lineuxyz/vozcrita.git && cd vozcrita && npm install && npm run dev
```

Requires Node.js 24 and, on macOS, the Xcode command line tools. See [docs/ARQUITETURA.md](docs/ARQUITETURA.md) (in Portuguese) for the architecture.

## Licença

[MIT](LICENSE).
