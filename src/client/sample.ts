import { review } from '../shared/srs';
import { newWord, type Word } from '../shared/words';

const verb = (german: string, present: string, preterite: string, participle: string, auxiliary: string, de: string, en: string, ne: string, example: string) =>
  newWord({ german, type: 'verb', present, preterite, participle, auxiliary, de, en, ne, example, checked: true });
const noun = (german: string, plural: string, de: string, en: string, ne: string, example: string) =>
  newWord({ german, type: 'noun', plural, de, en, ne, example, checked: true });

export const sampleWords = (): Word[] => [
  noun('die Prüfung', 'Prüfungen', 'ein Test, der zeigt, was man kann', 'exam', 'परीक्षा', 'Die Prüfung war nicht leicht.'),
  noun('der Berg', 'Berge', 'eine hohe Erhebung im Gelände', 'mountain', 'पहाड', 'Der Berg ist sehr hoch.'),
  noun('das Wörterbuch', 'Wörterbücher', 'ein Buch, in dem Wörter erklärt werden', 'dictionary', 'शब्दकोश', 'Ich suche das Wort im Wörterbuch.'),
  verb('aufstehen', 'stehe auf, stehst auf, steht auf, stehen auf, steht auf, stehen auf', 'stand auf', 'aufgestanden', 'sein', 'das Bett verlassen', 'to get up', 'उठ्नु', 'Ich stehe um sieben Uhr auf.'),
  verb('lernen', 'lerne, lernst, lernt, lernen, lernt, lernen', 'lernte', 'gelernt', 'haben', 'Wissen oder eine Fähigkeit erwerben', 'to learn', 'सिक्नु', 'Wir lernen jeden Tag Deutsch.'),
  newWord({ german: 'schwierig', type: 'adjective', de: 'nicht leicht', en: 'difficult', ne: 'गाह्रो', example: 'Die Aufgabe ist schwierig.', checked: true }),
].map((w, i) => (i === 1 ? review(w, 'got') : w));

export const sampleScan = (): Word[] => [
  newWord({ german: 'die Reise', type: 'noun', plural: 'Reisen', de: 'eine Fahrt an einen anderen Ort', en: 'journey, trip', ne: 'यात्रा', example: 'Die Reise dauert drei Stunden.' }),
  newWord({ german: 'schreiben', type: 'verb', present: 'schreibe, schreibst, schreibt, schreiben, schreibt, schreiben', preterite: 'schrieb', participle: 'geschrieben', auxiliary: 'haben', de: 'Wörter auf Papier bringen', en: 'to write', ne: 'लेख्नु', example: 'Sie schreibt einen Brief.' }),
  newWord({ german: 'der Berg', type: 'noun', plural: 'Berge', de: 'eine hohe Erhebung im Gelände', en: 'mountain', ne: 'पहाड', example: 'Wir wandern auf den Berg.' }),
];
