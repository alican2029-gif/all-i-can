// Verwaltung → „Module & Funktionen“ (Phase E, 7a): Firmenschalter je Modul und für sensible KI-Funktionen.
// Ein ausgeschaltetes Modul verschwindet aus Menü, Suche und Start; neue Daten sperrt die Datenbank, KI-Aufrufe der Server.
// Es werden nie Daten gelöscht oder verändert, der Audit-Trail bleibt sichtbar.
import { useState, useSyncExternalStore } from 'react';
import { LuLock } from 'react-icons/lu';
import { useStore } from '../lib/store';
import { areaLabelFor, usePerm } from '../lib/perm';
import { NAV } from '../components/Shell';
import { Btn, Card, Notice } from '../components/ui';
import { FEATURE_CATALOG, NEVER_OFF_REASON, QMS_KERN_OFF, dependentsOf, featureDef, featureOn, isQmsKern } from '../lib/featureLogic';
import { featureBusy, featureLabel, setFeature } from '../lib/featureStore';
import { cloudEnabled } from '../lib/db/env';
import { toast } from '../lib/toast';
import { cx } from '../lib/util';
import { AiAssetCard, AiLiveCard } from './Einstellungen';

const GROUPS = ['Überblick', 'Tagesgeschäft', 'Problemlösung', 'Vorbeugung', 'Projekte & Entwicklung', 'Managementsystem', 'System'];

function ModuleRow({ k, label }: { k: string; label: string }) {
  const perm = usePerm();
  const flags = useStore((s) => s.features);
  const [busy, setBusy] = useState(false);
  const anyBusy = useSyncExternalStore(featureBusy.subscribe, featureBusy.get, () => false);   // alle Schalter warten, bis die Änderung durch ist
  const on = featureOn(flags, k);
  const needs = featureDef(k)?.requires ?? [];
  const usedBy = dependentsOf(k);
  const change = async (next: boolean) => {
    setBusy(true);
    try { await setFeature(k, next); toast(`„${label}“ ${next ? 'eingeschaltet' : 'ausgeschaltet'}.`); }
    catch (e) { toast((e as { message?: string }).message ?? 'Nicht gespeichert.', 'warn'); }
    setBusy(false);
  };
  return (
    <li className="flex items-start gap-3 py-2" data-testid={`feature-row-${k}`}>
      <input type="checkbox" role="switch" id={`feature-${k}`} checked={on} disabled={!perm.editSettings || busy || anyBusy} onChange={(e) => void change(e.target.checked)}
        className="mt-0.5 size-5 shrink-0" data-testid={`feature-${k}`} aria-label={`Modul ${label}`} />
      <label htmlFor={`feature-${k}`} className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{label} <span className={cx('ml-1 rounded-full px-2 py-0.5 text-xs font-bold', on ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700')}>{on ? 'An' : 'Aus'}</span></span>
        {(needs.length > 0 || usedBy.length > 0) && (
          <span className="block text-xs text-slate-600">
            {needs.length > 0 && <>Braucht: {needs.map(featureLabel).join(', ')}. </>}
            {usedBy.length > 0 && <>Wird gebraucht von: {usedBy.map(featureLabel).join(', ')}.</>}
          </span>
        )}
      </label>
    </li>
  );
}

/** Startprofil „QMS-Kern“: parkt Lehrlingsplan, Team-Board, Live-Sitzungen, Anlagen, Schichtübergabe und den Lagerplatz-Teil der Wareneingangsprüfung */
function ProfileCard() {
  const perm = usePerm();
  const flags = useStore((s) => s.features);
  const [busy, setBusy] = useState(false);
  const active = isQmsKern(flags);
  const apply = async () => {
    setBusy(true);
    try {
      for (const k of QMS_KERN_OFF) if (featureOn(flags, k)) await setFeature(k, false);
      toast('Profil „QMS-Kern“ angewendet.');
    } catch (e) { toast((e as { message?: string }).message ?? 'Nicht vollständig angewendet.', 'warn'); }
    setBusy(false);
  };
  return (
    <Card title="Startprofil „QMS-Kern“">
      <div data-testid="profile-card" className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-slate-700">
          Geparkt: {QMS_KERN_OFF.map(featureLabel).join(', ')}. Alles andere bleibt an. Nichts wird gelöscht – die Bereiche lassen sich unten einzeln wieder einschalten.
          <span className={cx('ml-2 rounded-full px-2 py-0.5 text-xs font-bold', active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700')}>{active ? 'Profil aktiv' : 'Profil nicht aktiv'}</span>
        </p>
        <Btn variant="soft" disabled={!perm.editSettings || busy || active} onClick={() => void apply()} data-testid="apply-profile">QMS-Kern-Profil anwenden</Btn>
      </div>
    </Card>
  );
}

export function ModuleTab() {
  const perm = usePerm();
  const lager = featureOn(useStore((s) => s.features), 'pruef_lager');
  const labels = new Map(NAV.map((n) => [n.area as string, n.label]));
  const switchable = new Set(FEATURE_CATALOG.filter((f) => !f.neverOff && !f.key.startsWith('ai_')).map((f) => f.key));
  return (
    <div className="space-y-4" data-testid="module-tab">
      <Notice kind="info">
        Hier legen Host und Administratoren fest, welche Module Ihre Firma nutzt. Ein ausgeschaltetes Modul verschwindet aus Menü, Suche und Startseite; neue Einträge sind dann gesperrt
        (auch am Tablet und über die Server-Schnittstellen). <strong>Vorhandene Daten bleiben unverändert erhalten</strong> und der Audit-Trail bleibt lesbar – beim erneuten Einschalten ist alles wieder da.
        Jede Änderung steht mit altem und neuem Zustand im Audit-Trail.{!cloudEnabled && ' Im lokalen Prototyp-Modus gilt die Auswahl nur in diesem Browser.'}
      </Notice>
      {!perm.editSettings && <Notice kind="warn">Sie dürfen die Schalter ansehen, aber nicht ändern (nur Host und Administratoren).</Notice>}

      {cloudEnabled && (
        <div className="space-y-3" data-testid="module-ki">
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-600">Sensible KI-Funktionen (Standard: aus)</h3>
          <AiLiveCard />
          <AiAssetCard />
        </div>
      )}

      <ProfileCard />

      {GROUPS.map((g) => {
        const rows = NAV.filter((n) => n.group === g && switchable.has(n.area));
        if (!rows.length) return null;
        return (
          <Card key={g} title={g}>
            <ul className="divide-y divide-slate-100">{rows.map((n) => <ModuleRow key={n.area} k={n.area} label={areaLabelFor(n.area, lager, n.label)} />)}</ul>
          </Card>
        );
      })}

      <Card title="Teilfunktionen">
        <ul className="divide-y divide-slate-100"><ModuleRow k="pruef_lager" label="Prüflager & Lagerplätze (Teil der Wareneingangsprüfung)" /><ModuleRow k="zeugnis" label="Zeugnisprüfung (Zeugnisse prüfen, Zeugnispflicht im Prüfauftrag, Lieferanten-Kennzahl)" /><ModuleRow k="erstpruefung" label="Abteilungs-Erstprüfung (interne Meldungen zuerst durch die betroffene Abteilung)" /></ul>
        <p className="mt-1 text-xs text-slate-600">Aus: Die Wareneingangsprüfung läuft ohne Lagerort, Prüflagerplatz, Scan, Umbuchung und Hochregal-Fluss. An: voller Ablauf „Prüf-Routing“. Zeugnisprüfung aus: keine Zeugnispflicht im Prüfauftrag, Zeugnisse und Kennzahl bleiben gespeichert, werden aber nicht verlangt. Abteilungs-Erstprüfung (Standard aus): interne Meldungen sehen zuerst nur Melder, die Abteilung und QM; erst nach der Freigabe zählen sie in Pareto und Kennzahlen. Abteilungen und Fristen stellen Host und Administratoren unter Einstellungen → Abteilungen ein.</p>
      </Card>

      <Card title="Immer aktiv">
        <ul className="space-y-1.5 text-sm text-slate-700" data-testid="feature-never-off">
          {Object.entries(NEVER_OFF_REASON).map(([k, why]) => (
            <li key={k} className="flex items-start gap-2"><LuLock className="mt-0.5 shrink-0 text-slate-500" aria-hidden /><span><strong>{labels.get(k) ?? featureLabel(k)}</strong> – {why}</span></li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
