# Arquitetura do Vozcrita

Este documento mostra como o Vozcrita é montado por dentro: quais processos existem, o caminho que a sua voz faz até virar texto salvo, o que fica guardado e as decisões de segurança. Para o que o aplicativo faz e o que já foi testado, veja o [README](../README.md).

- [Visão geral](#visão-geral)
- [O caminho de um ditado](#o-caminho-de-um-ditado)
- [O corte do áudio](#o-corte-do-áudio)
- [Pausas, parágrafos e a formatação](#pausas-parágrafos-e-a-formatação)
- [Os estados do gravador](#os-estados-do-gravador)
- [Reuniões](#reuniões)
- [Canais entre a interface e o núcleo](#canais-entre-a-interface-e-o-núcleo)
- [O que fica guardado](#o-que-fica-guardado)
- [Segurança](#segurança)
- [Testes](#testes)

## Visão geral

O Vozcrita é um aplicativo Electron com três camadas. A interface não tem acesso ao sistema: tudo o que ela precisa passa por uma ponte estreita até o processo principal, que é quem transcreve, salva e fala com a rede.

```mermaid
flowchart TB
    subgraph interface["Interface (renderer): React, isolada do sistema"]
        ui[Telas: ditado, histórico, ajustes]
        audio[Captura do áudio<br>AudioWorklet a 16 kHz]
        corte[Corte por silêncio]
        ui --- audio --> corte
    end

    ponte["Ponte (preload): window.vozcrita<br>só as funções da API, nada de Node"]

    subgraph nucleo["Núcleo (processo principal)"]
        ipc[Canais IPC<br>confere quem chama e valida com zod]
        sessao[Sessão de gravação<br>fila de trechos]
        fala[Fala: whisper.cpp]
        polimento[Formatação: API da Anthropic]
        dados[(SQLite<br>vozcrita.db)]
        reuniao[Detector de reuniões]
        app[Janela, atalho global, bandeja]
        ipc --> sessao
        sessao --> fala
        sessao --> polimento
        sessao --> dados
        reuniao --> app
    end

    corte -- trechos de fala --> ponte
    ponte <--> ipc
    fala -. modelo baixado uma vez .-> hf([huggingface.co])
    polimento -. só texto, e só com chave .-> anthropic([api.anthropic.com])
    reuniao -. quem está com o microfone .-> so([Sistema operacional])
```

| Camada    | Pasta           | Responsabilidade                                                                  |
| --------- | --------------- | --------------------------------------------------------------------------------- |
| Interface | `src/renderer/` | Telas em React, captura do microfone, corte do áudio em trechos de fala           |
| Ponte     | `src/preload/`  | Expõe `window.vozcrita`, a única porta da interface para o resto                  |
| Núcleo    | `src/main/`     | Transcrição, formatação, banco de dados, detecção de reuniões, janela e bandeja   |
| Comum     | `src/shared/`   | Tipos, validação e as regras puras (corte do áudio, pausas) usadas dos dois lados |

As regras que decidem alguma coisa (onde uma frase termina, quando uma pausa vira parágrafo, quando uma chamada começou) são funções puras: recebem o estado e devolvem o próximo, sem tocar em microfone, relógio ou disco. É isso que permite testá-las sem abrir o aplicativo.

## O caminho de um ditado

```mermaid
sequenceDiagram
    actor voce as Você
    participant ui as Interface
    participant nucleo as Núcleo (sessão)
    participant whisper as Whisper local
    participant claude as Claude (opcional)
    participant db as SQLite

    voce->>ui: aperta o atalho
    ui->>nucleo: session:start
    nucleo-->>ui: id da sessão
    loop a cada frase
        voce->>ui: fala e faz uma pausa
        ui->>nucleo: session:push-audio (um trecho)
        nucleo->>whisper: transcreve o trecho
        whisper-->>nucleo: texto e tempos
        nucleo-->>ui: event:session (segmento)
        ui-->>voce: o texto aparece na tela
    end
    voce->>ui: aperta o atalho de novo
    ui->>nucleo: session:finish
    nucleo->>nucleo: espera a fila e monta os parágrafos
    opt chave cadastrada e formatação ligada
        nucleo->>claude: texto com as pausas marcadas
        claude-->>nucleo: texto formatado
    end
    nucleo->>db: salva só o texto
    nucleo-->>ui: transcrição pronta
    ui->>nucleo: app:copy-text
```

Três decisões aparecem nesse caminho:

- **O áudio viaja em trechos, não em fluxo contínuo.** A interface só envia um trecho quando a frase termina. O núcleo põe os trechos em uma fila e transcreve um de cada vez, na ordem; `session:push-audio` responde na hora, sem esperar a transcrição.
- **Uma falha em um trecho ou no Claude não perde a gravação.** Se um trecho não puder ser transcrito, a sessão segue e conta a falha. Se o Claude falhar, o texto do Whisper é salvo assim mesmo e a interface recebe o motivo para avisar você. Sem chave, o texto é salvo sem formatação. Só se perde o que foi dito quando nenhum trecho pôde ser transcrito ou quando o salvamento falha.
- **O áudio não é guardado.** Cada trecho existe na memória até ser transcrito e é descartado em seguida. No disco fica só o texto.

## O corte do áudio

O áudio chega em quadros pequenos, a 16 kHz. O segmentador (`src/shared/segmenter.ts`) mede a energia de cada quadro e decide, quadro a quadro, se aquilo é voz. Ele não usa um modelo de detecção de voz: compara o volume do momento com o ruído de fundo.

| Regra                             | Valor   | Para quê                                               |
| --------------------------------- | ------- | ------------------------------------------------------ |
| Voz = volume acima do fundo       | 3 vezes | Separar fala de ruído ambiente                         |
| Ruído de fundo                    | 1,5 s   | O momento mais quieto dessa janela é tomado como fundo |
| Silêncio que fecha um trecho      | 0,6 s   | Uma frase terminou                                     |
| Voz mínima em um trecho           | 0,2 s   | Descartar cliques e estalos                            |
| Trecho mais longo                 | 25 s    | O Whisper trabalha em janelas de 30 s                  |
| Áudio guardado de antes da fala   | 0,3 s   | Não cortar a primeira sílaba                           |
| Silêncio mantido no fim do trecho | 0,2 s   | Não cortar a última                                    |

Em ambiente muito barulhento o fundo sobe e o corte piora; é uma limitação conhecida.

## Pausas, parágrafos e a formatação

O Whisper devolve o texto de cada trecho com os tempos de início e fim. Como cada trecho carrega um pouco de silêncio nas pontas, o núcleo ajusta esses tempos para a parte em que havia voz (`src/main/session/chunk-timing.ts`); sem isso, toda pausa pareceria meio segundo mais curta do que foi.

Com os tempos certos, o silêncio entre dois segmentos vira informação (`src/shared/pauses.ts`):

| Silêncio entre dois segmentos | Sem chave da API     | Com chave da API             |
| ----------------------------- | -------------------- | ---------------------------- |
| Menos de 0,6 s                | Segue na mesma frase | Nada é marcado               |
| De 0,6 s a 1,5 s              | Segue na mesma frase | Marcado como `[pausa curta]` |
| 1,5 s ou mais                 | Parágrafo novo       | Marcado como `[pausa longa]` |

Quando há chave e a formatação está ligada, o texto com as marcas vai para o Claude, que decide a pontuação e os parágrafos. As marcas servem só de pista: o modelo é instruído a nunca escrevê-las, e o núcleo ainda as remove da resposta antes de salvar, caso alguma escape.

Há dois estilos de formatação nos ajustes (limpo e fiel) e três modelos (Claude Opus 5.5, Sonnet 5.5 e Haiku 5.5). Nas reuniões o pedido é outro: o Claude recebe o diálogo (quem falou e quando, sem marcas de pausa) e devolve um título e notas estruturadas (resumo, tópicos, decisões e próximos passos), validadas por um esquema antes de serem salvas.

> A formatação e as notas são cobertas por testes com um modelo simulado. Ainda não rodaram com uma chave de verdade.

## Os estados do gravador

A tela de gravação é guiada por uma máquina de estados (`src/renderer/src/lib/recorder-state.ts`). O ícone da bandeja e o atalho global mandam os mesmos comandos que os botões da janela, então os três caminhos passam por ela.

```mermaid
stateDiagram-v2
    [*] --> Parado
    Parado --> Abrindo: novo ditado ou reunião
    Abrindo --> Gravando: microfone aberto
    Abrindo --> Parado: falha ao abrir
    Gravando --> EmPausa: pausar
    EmPausa --> Gravando: retomar
    Gravando --> Finalizando: terminar
    EmPausa --> Finalizando: terminar
    Finalizando --> Parado: texto salvo ou nada ouvido
    Finalizando --> Parado: falha
    Gravando --> Parado: descartar
    EmPausa --> Parado: descartar

    EmPausa: Em pausa
```

Na pausa, a faixa de áudio é desligada em vez de fechada: reabrir o microfone poderia falhar no meio de uma gravação. Uma faixa desligada entrega silêncio, então nada do que for dito é sequer capturado. O relógio da gravação para, e o custo é o indicador de microfone do sistema continuar aceso.

Ao pausar, o trecho em andamento é fechado e a linha do tempo da gravação avança 1,5 s, o mesmo valor que separa parágrafos. É por isso que, em um ditado sem formatação pelo Claude, o que vem depois da pausa começa um parágrafo novo no texto salvo.

Se o microfone for desconectado no meio de uma gravação, ela é finalizada sozinha com o que já foi ouvido. "Falha ao abrir" cobre o microfone negado ou ausente e o modelo de voz ainda não baixado.

## Reuniões

O Vozcrita não escuta nada para saber se há uma chamada. Ele pergunta ao sistema operacional **quais programas estão com o microfone aberto** e compara com uma lista de aplicativos de reunião.

```mermaid
flowchart TD
    sonda[A cada 2 s:<br>quem está com o microfone?] --> regra{É um app<br>de reunião?}
    regra -- não --> sonda
    regra -- sim --> espera{Segurou o microfone<br>por 4 s?}
    espera -- não --> sonda
    espera -- sim --> aviso[Aviso: gravar<br>esta reunião?]
    aviso -- você aceita --> grava[Grava microfone e<br>áudio do computador,<br>até você terminar]
    aviso -- você ignora --> some[O aviso some quando<br>o microfone fica livre por 10 s]
```

| Sistema | Como a pergunta é feita                                              |
| ------- | -------------------------------------------------------------------- |
| macOS   | Um utilitário em Swift (`native/macos/mic-users.swift`); macOS 14.2+ |
| Windows | Leitura do registro de consentimento do microfone (`reg query`)      |
| Linux   | `pactl list source-outputs`                                          |

O aviso aparece como uma faixa na janela e, se a janela não estiver em foco, como notificação do sistema. Se você ignorar, a mesma chamada não é avisada de novo. O fim da chamada não encerra a gravação: quem termina é você.

Os 10 segundos de espera existem porque as pessoas se silenciam durante a chamada, e isso solta o microfone por instantes.

Para ouvir o outro lado, a interface pede uma "captura de tela" e o núcleo responde só com o som que o computador está tocando; a imagem entregue é a da própria janela do aplicativo, então nenhuma tela é capturada. No texto, as falas ficam separadas em "Você" (microfone) e "Participantes" (áudio do computador).

> Só a sonda do macOS foi exercitada. O aviso, a captura do áudio do computador e as sondas do Windows e do Linux ainda não foram testados em uma chamada real.

## Canais entre a interface e o núcleo

A interface chama o núcleo por canais nomeados. Todo canal de pedido responde com o mesmo envelope: `{ success: true, data }` ou `{ success: false, error: { code, message } }`.

| Canal                                              | O que faz                                                                     |
| -------------------------------------------------- | ----------------------------------------------------------------------------- |
| `transcripts:list`, `transcripts:get`              | Lista o histórico (com busca) e abre uma transcrição                          |
| `transcripts:update`, `transcripts:remove`         | Altera campos de uma transcrição (a interface só renomeia) e apaga            |
| `transcripts:polish`                               | Refaz a formatação de uma transcrição já salva                                |
| `settings:get`, `settings:update`                  | Lê e altera os ajustes                                                        |
| `api-key:status`, `api-key:save`, `api-key:clear`  | Diz se há chave, guarda e apaga. Só os 4 últimos caracteres voltam            |
| `speech:status`, `speech:download`                 | Estado e download do modelo de voz                                            |
| `session:start`, `session:push-audio`              | Abre uma gravação e entrega cada trecho de fala                               |
| `session:finish`, `session:cancel`                 | Fecha e salva, ou descarta                                                    |
| `app:info`, `app:copy-text`, `app:report-recorder` | Versão, cópia para a área de transferência, estado da gravação para a bandeja |

Do núcleo para a interface vão cinco avisos: `event:session` (um segmento reconhecido, a etapa atual, um trecho que falhou), `event:speech-status` (progresso do download), `event:meeting-detected`, `event:meeting-ended` e `event:command` (o atalho global ou a bandeja pedindo para começar, pausar ou terminar).

## O que fica guardado

O banco `vozcrita.db` (que também guarda a chave cifrada, na tabela `settings`) e os modelos de voz ficam na pasta de dados do aplicativo, no seu usuário. Há ainda um arquivo de log, `vozcrita.log`, na pasta de logs do sistema.

```mermaid
erDiagram
    transcripts ||--|| transcripts_fts : "indexada em"
    transcripts {
        TEXT id PK
        TEXT kind "dictation ou meeting"
        TEXT title
        TEXT raw_text "o texto do Whisper"
        TEXT polished_text "o texto formatado, se houver"
        TEXT notes_json "notas de reunião, se houver"
        TEXT segments_json "cada fala com seus tempos"
        TEXT language
        INTEGER duration_ms
        INTEGER created_at
    }
    transcripts_fts {
        TEXT id
        TEXT title
        TEXT body
    }
    settings {
        TEXT key PK
        TEXT value_json
    }
```

- O banco usa o SQLite que já vem no Node (`node:sqlite`), em modo WAL, com migrações numeradas.
- A busca usa FTS5 sem diferenciar acentos: "reuniao" encontra "reunião".
- Os ajustes são validados na leitura e na escrita. Um valor salvo que deixou de ser válido volta ao padrão sem derrubar os outros.
- A chave da API é cifrada pelo cofre do sistema (Keychain, DPAPI ou libsecret). Onde não houver cofre, ou onde ele for fraco, o aplicativo se recusa a guardar a chave.

## Segurança

| Decisão                                                  | Por quê                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| Interface em sandbox, com `contextIsolation` e sem Node  | Um erro na interface não alcança o sistema                               |
| Ponte só com as funções da API                           | A interface não tem acesso direto ao IPC nem ao Electron                 |
| Todo canal confere o endereço de quem chamou             | Só a página do próprio aplicativo fala com o núcleo                      |
| Toda entrada validada com zod                            | O núcleo não confia no que vem da interface                              |
| Erros viram um código, não a mensagem original           | A mensagem pode citar arquivos ou trechos de texto; ela fica só no log   |
| CSP sem rede: `connect-src 'self'`                       | A interface não consegue falar com a internet                            |
| Navegação bloqueada; links abrem no navegador            | A janela nunca sai da página do aplicativo                               |
| Microfone e áudio do sistema só para a própria interface | Nenhuma outra página recebe permissão de mídia; a câmera é sempre negada |
| Modelos conferidos por SHA-256                           | Um download corrompido ou trocado é recusado                             |
| Fuses do Electron: sem `runAsNode`, só o `asar` íntegro  | O aplicativo empacotado não pode ser usado para rodar outro código       |

Pontos em aberto, anotados na revisão de segurança: o CSP ainda permite estilos embutidos (`style-src 'unsafe-inline'`), as ações do GitHub estão fixadas por versão maior e não por commit, e a variável de ambiente `ANTHROPIC_API_KEY`, aceita como alternativa à chave cadastrada, aparece na interface como se fosse uma chave salva (e "Remover chave" não a remove).

## Testes

- **Unitários (Vitest).** As regras puras e a maior parte dos módulos do núcleo (sessão, fala, formatação, banco, canais, detecção de reuniões, bandeja), com o Whisper e o Claude substituídos por versões simuladas. As permissões de mídia, a janela e o atalho global não têm teste unitário.
- **Ponta a ponta (Playwright).** O aplicativo de verdade é aberto; uma frase gravada por voz sintetizada entra no lugar do microfone, o modelo Base transcreve, e o teste confere o texto na tela, que o ditado aparece no histórico e, quando a área de transferência pode ser restaurada depois, que o texto foi copiado. Esse teste só roda no macOS. Também cobre a primeira abertura, a pausa e os comandos que a bandeja envia (o clique no menu em si não é alcançável por teste).

```bash
npm test
```

```bash
npm run test:e2e
```
