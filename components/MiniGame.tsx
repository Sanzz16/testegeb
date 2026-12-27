"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Hand, Scissors, Gem } from "lucide-react";

type Move = "rock" | "paper" | "scissors";
const MOVES: { key: Move; label: string; icon: typeof Hand }[] = [
  { key: "rock", label: "Batu", icon: Gem },
  { key: "paper", label: "Kertas", icon: Hand },
  { key: "scissors", label: "Gunting", icon: Scissors }
];
const EMOJI: Record<Move, string> = { rock: "✊", paper: "✋", scissors: "✌️" };
const BEATS: Record<Move, Move> = { rock: "scissors", paper: "rock", scissors: "paper" };

/**
 * Two-player rock-paper-scissors over the signaling channel.
 * Both pick secretly; when both have moved the result reveals. First to
 * win 3 rounds takes the match. Rounds auto-reset for the next duel.
 */
export default function MiniGame({
  remoteEvent,
  onMove,
  onReset,
  myName,
  peerName
}: {
  remoteEvent: { move: unknown; reset: boolean; seq: number } | null;
  onMove: (m: Move) => void;
  onReset: () => void;
  myName: string;
  peerName: string;
}) {
  const [mine, setMine] = useState<Move | null>(null);
  const [theirs, setTheirs] = useState<Move | null>(null);
  const [score, setScore] = useState({ me: 0, them: 0 });
  const [round, setRound] = useState(1);
  const lastSeq = useRef(0);
  const scoredRef = useRef(0);

  const done = !!mine && !!theirs;
  const iWon = done && BEATS[mine!] === theirs;
  const theyWon = done && BEATS[theirs!] === mine;
  const draw = done && mine === theirs;
  const matchWinner = score.me >= 3 ? "me" : score.them >= 3 ? "them" : null;

  useEffect(() => {
    if (!remoteEvent || remoteEvent.seq === lastSeq.current) return;
    lastSeq.current = remoteEvent.seq;
    if (remoteEvent.reset) {
      setMine(null);
      setTheirs(null);
      setScore({ me: 0, them: 0 });
      setRound(1);
      scoredRef.current = 0;
    } else if (remoteEvent.move === "rock" || remoteEvent.move === "paper" || remoteEvent.move === "scissors") {
      setTheirs(remoteEvent.move);
    }
  }, [remoteEvent]);

  // Score the round once both moves are in.
  useEffect(() => {
    if (!done || scoredRef.current === round) return;
    scoredRef.current = round;
    setScore(s => ({
      me: s.me + (iWon ? 1 : 0),
      them: s.them + (theyWon ? 1 : 0)
    }));
  }, [done, iWon, theyWon, round]);

  function pick(m: Move) {
    if (mine) return;
    setMine(m);
    onMove(m);
  }

  function nextRound() {
    setMine(null);
    setTheirs(null);
    setRound(r => r + 1);
  }

  function restart() {
    setMine(null);
    setTheirs(null);
    setScore({ me: 0, them: 0 });
    setRound(1);
    scoredRef.current = 0;
    onReset();
  }

  return (
    <div className="mini-game">
      <div className="game-score">
        <span className="game-side"><b>{myName}</b><i>{score.me}</i></span>
        <span className="game-vs">VS</span>
        <span className="game-side"><b>{peerName}</b><i>{score.them}</i></span>
      </div>
      <p className="game-round">Ronde {round} · first to 3 menang</p>

      {matchWinner ? (
        <div className="game-result">
          <span className="game-trophy">{matchWinner === "me" ? "🏆 Kamu menang!" : "🏆 Temanmu menang"}</span>
          <button type="button" className="primary" onClick={restart}><RotateCcw size={15} /> Main lagi</button>
        </div>
      ) : done ? (
        <div className="game-result">
          <div className="game-hands">
            <span>{EMOJI[mine!]}</span><em>vs</em><span>{EMOJI[theirs!]}</span>
          </div>
          <b>{draw ? "Seri! Pilih lagi yuk" : iWon ? "Kamu menang ronde ini 🎉" : "Temanmu menang ronde ini"}</b>
          <button type="button" className="primary" onClick={nextRound}>Ronde berikutnya</button>
        </div>
      ) : (
        <>
          <div className="game-picks">
            {MOVES.map(m => {
              const Icon = m.icon;
              return (
                <button key={m.key} type="button" className={mine === m.key ? "game-pick active" : "game-pick"} disabled={!!mine} onClick={() => pick(m.key)}>
                  <span>{EMOJI[m.key]}</span><Icon size={13} /> {m.label}
                </button>
              );
            })}
          </div>
          <p className="game-status">
            {!mine && !theirs && "Pilih gerakanmu — temanmu juga memilih…"}
            {mine && !theirs && "Kamu sudah memilih ✅ Menunggu temanmu…"}
            {!mine && theirs && "Temanmu sudah memilih 🤫 Giliranmu!"}
          </p>
        </>
      )}

      {!matchWinner && (
        <button type="button" className="text-button" onClick={restart}>Ulang dari awal (skor 0-0)</button>
      )}
    </div>
  );
}
