const $ = (s) => document.querySelector(s);
const KEY = "ivory_stats_admin";
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n) => (n ?? 0).toLocaleString("fr-FR");
async function load(code) {
  $("#err").textContent = "";
  const r = await fetch("/api/stats/summary", { headers: { "x-admin-key": code } }).catch(() => null);
  if (!r) { $("#err").textContent = "Pas de connexion."; return; }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) { $("#err").textContent = d.error || "Erreur"; localStorage.removeItem(KEY); $("#f").hidden = false; return; }
  localStorage.setItem(KEY, code);
  $("#f").hidden = true; $("#reload").hidden = false; $("#out").hidden = false;
  $("#at").textContent = "Mis à jour le " + new Date(d.at).toLocaleString("fr-FR");
  const max = Math.max(1, ...d.daily.map((x) => Math.max(x.installs, x.active)));
  const plans = { free: "Gratuit", pro: "Premium mensuel", year: "Annuel", life: "À vie" };
  $("#out-data").hidden = false;
  $("#out-data").innerHTML = `
    <div class="grid">
      <div class="k hi"><b>${fmt(d.installs)}</b><span>téléphones au total</span></div>
      <div class="k"><b>${fmt(d.new7)}</b><span>nouveaux cette semaine</span></div>
      <div class="k"><b>${fmt(d.active1)}</b><span>actifs aujourd'hui</span></div>
      <div class="k"><b>${fmt(d.active7)}</b><span>actifs 7 derniers jours</span></div>
      <div class="k"><b>${fmt(d.engaged)}</b><span>ouvert 3 jours ou plus</span></div>
      <div class="k"><b>${fmt(d.android)}</b><span>via l'APK Android</span></div>
    </div>
    <h2>Essai et Premium</h2>
    <div class="grid">
      <div class="k"><b>${fmt(d.trialActive)}</b><span>essais en cours</span></div>
      <div class="k"><b>${fmt(d.trialEndedFree)}</b><span>essais finis, restés gratuits</span></div>
      <div class="k"><b style="color:var(--vert)">${fmt(d.premium)}</b><span>payants</span></div>
      <div class="k hi"><b>${d.conversion === null ? "—" : d.conversion + " %"}</b><span>passent Premium après l'essai</span></div>
    </div>
    <h2>14 derniers jours (orange : installations)</h2>
    <div class="bars">${d.daily.map((x) => `<div class="bar" title="${x.day} : ${x.installs} installations, ${x.active} actifs"><small>${x.installs || ""}</small><i style="height:${(x.installs / max) * 100}%"></i><em>${x.day.slice(8)}</em></div>`).join("")}</div>
    <h2>Par offre</h2>
    <table>${Object.entries(d.byPlan).map(([k, v]) => `<tr><td>${esc(plans[k] || k)}</td><td>${fmt(v)}</td></tr>`).join("")}</table>
    <h2>Par version</h2>
    <table>${Object.entries(d.versions).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${fmt(v)}</td></tr>`).join("")}</table>`;
}
$("#f").addEventListener("submit", (e) => { e.preventDefault(); load($("#key").value.trim().toUpperCase()); });
$("#reload").addEventListener("click", () => load(localStorage.getItem(KEY) || ""));
$("#out").addEventListener("click", () => { localStorage.removeItem(KEY); location.reload(); });
const saved = localStorage.getItem(KEY); if (saved) load(saved);
