import { useState } from "react";
import {
  Activity, ArrowUp, Bot, ChevronDown, CircleHelp, Command,
  Layers3, MessageSquare, Plus, Settings2, ShieldCheck, Sparkles
} from "lucide-react";
import type { WorkspaceView } from "@cleo/contracts";

const apiBase = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export default function App() {
  const [view, setView] = useState<WorkspaceView>("chat");
  const [draft, setDraft] = useState("");

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Cleo, accueil">
          <span className="brand-mark"><Sparkles size={17} /></span>
          <span>cleo</span>
          <span className="brand-beta">EARLY ACCESS</span>
        </a>
        <div className="topbar-actions">
          <span className="connection-state"><span /> Base prête</span>
          <button className="icon-button" aria-label="Paramètres" title="Paramètres">
            <Settings2 size={18} />
          </button>
        </div>
      </header>

      <div className="workspace-switch" role="tablist" aria-label="Espaces Cleo">
        <button
          role="tab"
          aria-selected={view === "chat"}
          className={view === "chat" ? "switch-tab active" : "switch-tab"}
          onClick={() => setView("chat")}
        >
          <MessageSquare size={16} /> Chat
        </button>
        <button
          role="tab"
          aria-selected={view === "agents"}
          className={view === "agents" ? "switch-tab active" : "switch-tab"}
          onClick={() => setView("agents")}
        >
          <Layers3 size={16} /> Agents
          <span className="tab-count">0</span>
        </button>
      </div>

      {view === "chat" ? (
        <section className="chat-view" aria-label="Discussion avec Cleo">
          <div className="chat-heading">
            <div>
              <p className="eyebrow">ESPACE DE TRAVAIL</p>
              <h1>On construit quelque chose.</h1>
              <p className="subheading">Un espace clair pour réfléchir, créer et avancer.</p>
            </div>
            <button className="new-chat-button" onClick={() => setDraft("")}>
              <Plus size={16} /><span>Nouveau chat</span>
            </button>
          </div>

          <div className="welcome-panel">
            <div className="welcome-icon"><Command size={22} /></div>
            <p className="eyebrow">BIENVENUE SUR CLEO</p>
            <h2>Votre espace IA prend forme.</h2>
            <p className="welcome-copy">
              L'interface et le serveur sont en cours de construction.
              Les connexions aux modèles seront ajoutées dans une prochaine étape.
            </p>
            <div className="capability-list">
              <div><MessageSquare size={16} /><span>Conversation multi-modèles</span><span className="coming-soon">À venir</span></div>
              <div><Bot size={16} /><span>Agents spécialisés à la demande</span><span className="coming-soon">À venir</span></div>
              <div><ShieldCheck size={16} /><span>Clés API sous votre contrôle</span><span className="coming-soon">À venir</span></div>
            </div>
          </div>

          <form className="composer" onSubmit={(event) => event.preventDefault()}>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Écrivez à Cleo…"
              rows={1}
              aria-label="Message à Cleo"
              disabled
            />
            <div className="composer-footer">
              <span className="composer-hint">Les modèles IA ne sont pas encore connectés.</span>
              <button className="send-button" type="submit" disabled aria-label="Envoyer">
                <ArrowUp size={18} />
              </button>
            </div>
          </form>
          <p className="disclaimer">Cleo peut se tromper. Vérifiez les informations importantes.</p>
        </section>
      ) : (
        <section className="agents-view" aria-label="Gestion des agents">
          <div className="agents-heading">
            <div>
              <p className="eyebrow">ORCHESTRATION</p>
              <h1>Vos agents</h1>
              <p className="subheading">Les agents seront créés selon les besoins de chaque mission.</p>
            </div>
            <span className="agent-total"><Activity size={15} /> 0 actif</span>
          </div>
          <div className="empty-agents">
            <div className="empty-agents-icon"><Bot size={25} /></div>
            <h2>Aucun agent pour le moment</h2>
            <p>L'orchestrateur n'est pas encore activé. Ici, vous pourrez suivre les missions, les résultats, les permissions et l'activité de chaque agent.</p>
            <span className="coming-soon large">Orchestration en préparation</span>
          </div>
        </section>
      )}

      <footer className="app-footer">
        <span><span className="footer-dot" /> Fondations en cours</span>
        <a href={apiBase + "/health"} target="_blank" rel="noreferrer">État de l'API <ChevronDown size={13} /></a>
        <span className="footer-help"><CircleHelp size={14} /> Aide</span>
      </footer>
    </main>
  );
}
