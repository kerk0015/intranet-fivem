import { PlayerDirectory } from '@/components/player-directory';

export default function CharactersPage() {
  return (
    <PlayerDirectory
      characterView
      title="Personajes"
      description="Vista centrada en el personaje IC (cada fila de users es un personaje; el dump no usa multipersonaje: identifier sin prefijo charN y multicharacter_slots vacía)."
    />
  );
}
