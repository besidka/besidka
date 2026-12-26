import type { VoiceNoticeId } from '~/utils/voice-chat/transport'

/** `waiting`: the chat model works on the answer for a while. */
export type SpokenNoticeId = VoiceNoticeId | 'waiting'

/**
 * What a voice that only reads texts tells the user besides the answer. A
 * live voice model says the same in its own words. One short sentence each,
 * because every sentence costs money.
 */
const NOTICES: Record<string, Record<SpokenNoticeId, string>> = {
  en: {
    approval: 'I need your permission first. Please look at the screen.',
    failed: 'I could not answer that. The details are on the screen.',
    onScreen: 'The rest of the answer is on the screen.',
    silent: 'It is done. The result is on the screen.',
    unheard: 'I did not hear the question. Please say it again.',
    waiting: 'One moment, I am still working on it.',
  },
  uk: {
    approval: 'Спершу потрібен твій дозвіл. Подивись, будь ласка, на екран.',
    failed: 'Не вдалося відповісти. Подробиці на екрані.',
    onScreen: 'Решта відповіді на екрані.',
    silent: 'Готово. Результат на екрані.',
    unheard: 'Питання не почуто. Повтори, будь ласка.',
    waiting: 'Хвилинку, відповідь ще готується.',
  },
  de: {
    approval: 'Ich brauche zuerst deine Erlaubnis. Sieh bitte auf den '
      + 'Bildschirm.',
    failed: 'Das konnte ich nicht beantworten. Die Details stehen auf dem '
      + 'Bildschirm.',
    onScreen: 'Der Rest der Antwort steht auf dem Bildschirm.',
    silent: 'Fertig. Das Ergebnis ist auf dem Bildschirm.',
    unheard: 'Ich habe die Frage nicht gehört. Bitte sag sie noch einmal.',
    waiting: 'Einen Moment, ich arbeite noch daran.',
  },
  fr: {
    approval: 'Il me faut d\'abord votre accord. Regardez l\'écran, s\'il '
      + 'vous plaît.',
    failed: 'Je n\'ai pas pu répondre. Les détails sont à l\'écran.',
    onScreen: 'La suite de la réponse est à l\'écran.',
    silent: 'C\'est fait. Le résultat est à l\'écran.',
    unheard: 'Je n\'ai pas entendu la question. Répétez, s\'il vous plaît.',
    waiting: 'Un instant, j\'y travaille encore.',
  },
  es: {
    approval: 'Primero necesito tu permiso. Mira la pantalla, por favor.',
    failed: 'No he podido responder. Los detalles están en la pantalla.',
    onScreen: 'El resto de la respuesta está en la pantalla.',
    silent: 'Listo. El resultado está en la pantalla.',
    unheard: 'No he oído la pregunta. Repítela, por favor.',
    waiting: 'Un momento, sigo trabajando en ello.',
  },
  it: {
    approval: 'Prima mi serve il tuo permesso. Guarda lo schermo, per favore.',
    failed: 'Non è stato possibile rispondere. I dettagli sono sullo schermo.',
    onScreen: 'Il resto della risposta è sullo schermo.',
    silent: 'Fatto. Il risultato è sullo schermo.',
    unheard: 'Non ho sentito la domanda. Ripetila, per favore.',
    waiting: 'Un momento, ci sto ancora lavorando.',
  },
  pt: {
    approval: 'Primeiro preciso da sua permissão. Olhe para a tela, por '
      + 'favor.',
    failed: 'Não consegui responder. Os detalhes estão na tela.',
    onScreen: 'O resto da resposta está na tela.',
    silent: 'Pronto. O resultado está na tela.',
    unheard: 'Não ouvi a pergunta. Repita, por favor.',
    waiting: 'Um momento, ainda estou trabalhando nisso.',
  },
  pl: {
    approval: 'Najpierw potrzebuję zgody. Spójrz, proszę, na ekran.',
    failed: 'Nie udało się odpowiedzieć. Szczegóły są na ekranie.',
    onScreen: 'Reszta odpowiedzi jest na ekranie.',
    silent: 'Gotowe. Wynik jest na ekranie.',
    unheard: 'Nie słyszę pytania. Proszę, powtórz.',
    waiting: 'Chwileczkę, jeszcze nad tym pracuję.',
  },
}

export function getSpokenNotice(
  noticeId: SpokenNoticeId,
  language: string,
): string {
  return (NOTICES[language] ?? NOTICES.en!)[noticeId]
}
