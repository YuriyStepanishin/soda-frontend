export const dictionarySections = [
  { id: 'products', label: 'Товар' },
  { id: 'routes', label: 'Маршрут' },
  { id: 'equipment', label: 'Обладнання' },
  { id: 'price', label: 'Прайс' },
] as const;

export type DictionarySection = (typeof dictionarySections)[number]['id'];
