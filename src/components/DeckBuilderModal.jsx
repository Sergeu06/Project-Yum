import React, { useEffect, useMemo, useState } from "react";
import { db, database, databaseRef, doc, get, getDoc, updateDoc } from "./firebase";
import "./DeckBuilderModal.css";

const PRESET_KEY = "deck_builder_presets_v1";
const LIMITS = { pvp: 10, raid: 7 };

export default function DeckBuilderModal({ uid, open, onClose }) {
  const [mode, setMode] = useState("pvp");
  const [allCards, setAllCards] = useState([]);
  const [deckPvp, setDeckPvp] = useState([]);
  const [deckRaid, setDeckRaid] = useState([]);
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [presets, setPresets] = useState([]);
  const [presetName, setPresetName] = useState("");

  useEffect(() => {
    if (!open || !uid) return;
    (async () => {
      const userSnap = await getDoc(doc(db, "users", uid));
      const data = userSnap.data() || {};
      const pvpIds = data.deck_pvp || [];
      const raidIds = data.deck_raid || [];
      setDeckPvp(pvpIds);
      setDeckRaid(raidIds);

      const sourceIds = [...new Set([...(data.cards || []), ...pvpIds, ...raidIds])];
      const cardEntries = await Promise.all(
        sourceIds.map(async (id) => {
          const snap = await get(databaseRef(database, `cards/${id}`));
          return snap.exists() ? { id, ...snap.val() } : null;
        })
      );
      setAllCards(cardEntries.filter(Boolean));
      const localPresets = JSON.parse(localStorage.getItem(PRESET_KEY) || "[]");
      setPresets(localPresets.filter((item) => item.uid === uid));
    })();
  }, [open, uid]);

  const activeDeck = mode === "pvp" ? deckPvp : deckRaid;
  const setActiveDeck = mode === "pvp" ? setDeckPvp : setDeckRaid;

  const cardsById = useMemo(
    () => new Map(allCards.map((card) => [card.id, card])),
    [allCards]
  );

  const deckCards = useMemo(
    () => activeDeck.map((id) => cardsById.get(id)).filter(Boolean),
    [activeDeck, cardsById]
  );

  const availableCards = useMemo(() => {
    const lowerQ = query.trim().toLowerCase();
    const sorted = allCards
      .filter((card) => {
        if (!lowerQ) return true;
        return (card.name || "").toLowerCase().includes(lowerQ);
      })
      .sort((a, b) => {
        if (sortBy === "cost") return (a.value || 0) - (b.value || 0);
        if (sortBy === "type") return String(a.type || "").localeCompare(String(b.type || ""));
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
    return sorted;
  }, [allCards, query, sortBy]);

  const toggleCard = (cardId) => {
    setActiveDeck((prev) => {
      if (prev.includes(cardId)) return prev.filter((id) => id !== cardId);
      if (prev.length >= LIMITS[mode]) return prev;
      return [...prev, cardId];
    });
  };

  const saveDeck = async () => {
    await updateDoc(doc(db, "users", uid), {
      deck_pvp: deckPvp,
      deck_raid: deckRaid,
    });
    onClose();
  };

  const savePreset = () => {
    if (!presetName.trim()) return;
    const next = [
      ...presets,
      {
        uid,
        id: `${Date.now()}`,
        name: presetName,
        mode,
        cards: [...activeDeck],
      },
    ];
    setPresets(next);
    setPresetName("");
    localStorage.setItem(PRESET_KEY, JSON.stringify(next));
  };

  const loadPreset = (preset) => {
    if (preset.mode !== mode) return;
    setActiveDeck(preset.cards || []);
  };

  if (!open) return null;

  return (
    <div className="deckbuilder-overlay" onClick={onClose}>
      <div className="deckbuilder-modal" onClick={(e) => e.stopPropagation()}>
        <h3>Собрать колоду</h3>
        <div className="deckbuilder-toolbar">
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="pvp">Дуэль</option>
            <option value="raid">Рейд</option>
          </select>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по названию" />
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="name">Сорт: имя</option>
            <option value="cost">Сорт: стоимость</option>
            <option value="type">Сорт: тип</option>
          </select>
        </div>

        <div className="deckbuilder-grid">
          <div>
            <div className="deckbuilder-title">Текущая колода ({deckCards.length}/{LIMITS[mode]})</div>
            <div className="deckbuilder-list">
              {deckCards.map((card) => (
                <button key={card.id} className="deck-chip in" onClick={() => toggleCard(card.id)}>
                  {card.name} · {card.value ?? 0}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="deckbuilder-title">Доступные карты</div>
            <div className="deckbuilder-list">
              {availableCards.map((card) => (
                <button
                  key={card.id}
                  className={`deck-chip ${activeDeck.includes(card.id) ? "in" : ""}`}
                  onClick={() => toggleCard(card.id)}
                >
                  {card.name} · {card.value ?? 0} · {card.type || "card"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="deckbuilder-presets">
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Имя пресета"
          />
          <button onClick={savePreset}>Сохранить пресет</button>
          {presets.filter((item) => item.mode === mode).map((preset) => (
            <button key={preset.id} onClick={() => loadPreset(preset)}>
              Загрузить: {preset.name}
            </button>
          ))}
        </div>

        <div className="deckbuilder-actions">
          <button onClick={saveDeck}>Сохранить</button>
          <button onClick={onClose}>Закрыть</button>
        </div>
      </div>
    </div>
  );
}
