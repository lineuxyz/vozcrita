import type { SessionStage } from '@shared/session'
import type { PolishStyle, Theme } from '@shared/settings'
import type { TranscriptKind } from '@shared/types'

/** Every word the interface shows, in one place. Sentence case, no exclamation marks. */

const kinds: Readonly<Record<TranscriptKind, string>> = {
  dictation: 'Ditado',
  meeting: 'Reunião'
}

const stages: Readonly<Record<SessionStage, string>> = {
  transcribing: 'Transcrevendo o fim do áudio…',
  polishing: 'Pontuando e formatando com Claude…',
  saving: 'Salvando…'
}

/** What went wrong and what to do about it, by failure code. */
const failures: Readonly<Record<string, string>> = {
  'mic-denied':
    'O Vozcrita não tem permissão para usar o microfone. Libere o acesso nos ajustes de privacidade do sistema e tente de novo.',
  'mic-missing': 'Nenhum microfone encontrado. Conecte um e tente de novo.',
  'mic-failed':
    'Não consegui abrir o microfone. Feche outros apps que o estejam usando e tente de novo.',
  'mic-lost': 'O microfone foi desconectado. Salvei o que já tinha sido dito.',
  'model-missing': 'O modelo de voz ainda não foi baixado.',
  'engine-failed': 'O modelo de voz não conseguiu transcrever este áudio. Tente gravar de novo.',
  'missing-key': 'Para formatar com Claude, adicione uma chave da Anthropic nos ajustes.',
  'invalid-key': 'A Anthropic recusou a chave. Confira-a nos ajustes.',
  'rate-limited':
    'A Anthropic está limitando os pedidos desta chave. Espere um pouco e tente de novo.',
  refused: 'O Claude não quis reescrever este texto. O original continua salvo.',
  truncated: 'O texto ficou longo demais para formatar de uma vez. O original continua salvo.',
  network: 'Sem conexão com a Anthropic. Confira a internet e tente de novo.',
  unavailable:
    'A Anthropic está fora do ar ou sobrecarregada. Tente de novo daqui a pouco; o original continua salvo.',
  unknown: 'Algo deu errado. Tente de novo.'
}

const themes: Readonly<Record<Theme, string>> = {
  system: 'Sistema',
  light: 'Claro',
  dark: 'Escuro'
}

const styles: Readonly<Record<PolishStyle, { label: string; hint: string }>> = {
  clean: {
    label: 'Limpo',
    hint: 'Tira vícios de fala ("né", "tipo") e recomeços. Mantém suas palavras.'
  },
  faithful: {
    label: 'Fiel',
    hint: 'Só pontua e separa parágrafos. Nenhuma palavra sai.'
  }
}

export const strings = {
  appName: 'Vozcrita',
  kinds,
  stages,
  themes,
  styles,
  failure: (code: string): string => failures[code] ?? failures.unknown,
  /** The window's title: the page on show, then the app. Null is the home screen. */
  windowTitle: (page: string | null): string => (page ? `${page} — Vozcrita` : 'Vozcrita'),

  startup: {
    failedTitle: 'O Vozcrita não conseguiu abrir',
    failedBody:
      'Não consegui ler os seus ajustes. Tente de novo; se continuar assim, feche o app e abra outra vez.',
    retry: 'Tentar de novo'
  },

  sidebar: {
    newDictation: 'Novo ditado',
    backToRecording: 'Voltar à gravação',
    recordMeeting: 'Gravar reunião',
    search: 'Buscar nas transcrições',
    searchPlaceholder: 'Buscar',
    history: 'Histórico',
    historyEmpty: 'O que você ditar fica guardado aqui, só neste computador.',
    searchEmpty: (query: string): string => `Nada encontrado para "${query}".`,
    historyFailed: 'Não consegui carregar o histórico.',
    retry: 'Tentar de novo',
    settings: 'Ajustes'
  },

  recorder: {
    idleDictation: 'Comece a falar. O texto aparece aqui.',
    /** The two halves of a sentence with the shortcut's key caps in the middle. */
    idleHintBefore: 'Em qualquer app,',
    idleHintAfter: 'começa e termina um ditado.',
    listening: 'Ouvindo…',
    pausedBody: 'Em pausa. Nada do que for dito agora é gravado.',
    newMeeting: 'Nova reunião',
    start: 'Começar ditado',
    pause: 'Pausar',
    resume: 'Retomar',
    stop: 'Terminar ditado',
    stopMeeting: 'Terminar reunião',
    discard: 'Descartar',
    dismiss: 'Entendi',
    ready: 'Pronto para ouvir',
    recordingDictation: 'Gravando ditado',
    recordingMeeting: 'Gravando reunião',
    pausedDictation: 'Ditado em pausa',
    pausedMeeting: 'Reunião em pausa',
    starting: 'Abrindo o microfone…',
    bothSides: 'Ouvindo você e os participantes.',
    micOnly:
      'Não consegui captar o som do computador, então só a sua voz está sendo gravada. Para ouvir os participantes, permita a gravação de áudio do sistema para o Vozcrita.',
    nothingHeard: 'Não ouvi nenhuma fala nessa gravação, então nada foi salvo.',
    failedChunks: (count: number): string =>
      count === 1
        ? 'Um trecho do áudio não pôde ser transcrito.'
        : `${count} trechos do áudio não puderam ser transcritos.`,
    noKey:
      'Sem uma chave da Anthropic, o texto sai como o modelo de voz entendeu, com pontuação mais simples.',
    addKey: 'Adicionar chave',
    you: 'Você',
    others: 'Participantes'
  },

  model: {
    title: 'Falta baixar o modelo de voz',
    body: 'A transcrição roda neste computador: seu áudio não sai daqui. O modelo é baixado uma vez só.',
    download: (size: string): string => `Baixar modelo (${size})`,
    downloading: (percent: string): string => `Baixando o modelo: ${percent}`,
    failed: 'O download não terminou. Confira a internet e tente de novo.',
    retry: 'Baixar de novo',
    ready: 'Pronto para usar',
    missing: 'Ainda não baixado',
    choose: 'Escolher outro modelo'
  },

  meetingBanner: {
    detected: (appName: string): string => `Há uma chamada em andamento (${appName}).`,
    record: 'Gravar reunião',
    dismiss: 'Agora não'
  },

  transcript: {
    copy: 'Copiar texto',
    copyNotes: 'Copiar notas',
    copied: 'Copiado',
    autoCopied: 'O texto já está na área de transferência. É só colar.',
    showOriginal: 'Original',
    showPolished: 'Formatado',
    versions: 'Versão do texto',
    polish: 'Formatar com Claude',
    polishAgain: 'Formatar de novo',
    writeNotes: 'Escrever notas',
    polishing: 'Formatando…',
    remove: 'Excluir',
    confirmRemove: 'Excluir de vez',
    title: 'Título',
    notesTab: 'Notas',
    transcriptTab: 'Transcrição',
    tabs: 'Partes da reunião',
    summary: 'Resumo',
    topics: 'Tópicos',
    decisions: 'Decisões',
    actions: 'Próximos passos',
    savedRaw: 'Salvo sem a formatação.',
    noNotes: 'Esta reunião foi salva sem notas.',
    loading: 'Abrindo…',
    missing: 'Esta transcrição não existe mais.',
    loadFailed: 'Não consegui abrir esta transcrição.',
    back: 'Voltar ao início',
    /** "Ditado de 24 s, 3 de dezembro de 2026 às 15:48". */
    recorded: (kind: TranscriptKind, duration: string, when: string): string =>
      `${kinds[kind]} de ${duration}, ${when}`
  },

  settings: {
    title: 'Ajustes',
    close: 'Fechar ajustes',
    speech: 'Transcrição',
    speechAbout: 'Feita neste computador. O áudio não sai daqui.',
    language: 'Idioma falado',
    languageHint:
      'Dizer o idioma evita erros. Deixe em "Detectar automaticamente" se você alterna entre idiomas.',
    speechModel: 'Modelo de voz',
    speechModelHint:
      'Modelos maiores entendem melhor e demoram mais. O arquivo é baixado uma vez só.',
    polish: 'Formatação com Claude',
    polishAbout: 'Opcional. Precisa de uma chave da Anthropic e de internet.',
    polishToggle: 'Formatar o texto com Claude',
    polishHint:
      'Claude pontua, separa parágrafos e escreve as notas das reuniões. Só o texto transcrito é enviado à Anthropic, nunca o áudio.',
    apiKey: 'Chave da Anthropic',
    apiKeyPlaceholder: 'sk-ant-…',
    apiKeySaved: (hint: string): string => `Chave salva (${hint}), cifrada pelo sistema.`,
    apiKeyHelp: 'A chave fica cifrada neste computador. Você cria uma em console.anthropic.com.',
    apiKeyInvalid: 'Isso não parece uma chave da Anthropic. Ela começa com "sk-ant-".',
    saveKey: 'Salvar chave',
    removeKey: 'Remover chave',
    style: 'Estilo',
    polishModel: 'Modelo do Claude',
    polishModelHint:
      'Se o modelo escolhido estiver indisponível, a Anthropic pode responder com outro.',
    dictation: 'Ditado',
    shortcut: 'Atalho global',
    shortcutHint: 'Começa e termina um ditado com o Vozcrita em segundo plano, em qualquer app.',
    shortcutChange: 'Trocar atalho',
    shortcutListening: 'Pressione a nova combinação… Esc cancela.',
    shortcutCancel: 'Cancelar',
    copyWhenDone: 'Copiar o texto ao terminar',
    copyWhenDoneHint: 'O ditado vai direto para a área de transferência, pronto para colar.',
    meetings: 'Reuniões',
    meetingDetection: 'Avisar quando houver uma chamada',
    meetingDetectionHint:
      'O Vozcrita percebe quando o Zoom, o Teams, o Meet ou outro app de chamadas usa o microfone e oferece gravar. Nada é gravado sem você confirmar.',
    appearance: 'Aparência',
    theme: 'Tema',
    themeHint: '"Sistema" acompanha o modo claro ou escuro do computador.',
    saveFailed: 'Não consegui salvar este ajuste.',
    version: (version: string): string => `Vozcrita ${version}`
  }
} as const
