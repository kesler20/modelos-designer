import * as React from "react";
import { Link } from "react-router-dom";
import { LuArrowUpRight, LuChartNoAxesCombined, LuPin, LuSearch, LuTags } from "react-icons/lu";
import type { AppSummary } from "../../../../shared/apps";
import Sidebar from "../../components/sidebar/Sidebar";
import EmptyList from "../../components/empty/EmptyList";
import DeploymentPlot from "./DeploymentPlot";
import { type GalleryPreview, useGalleryApps, useGalleryPins } from "./galleryData";
import "./galleryPreview.css";

const plotTags = { bar: "Bar chart", line: "Line chart", area: "Area chart", scatter: "Scatter plot", indicator: "Indicator" };

function tagsFor(app: AppSummary, preview?: GalleryPreview) {
  const tags = new Set(app.plots?.map(plot => plotTags[plot.type]) ?? []);
  if (preview) tags.add(preview.deployment.mode === "http" ? "Interactive" : "Scheduled");
  return [...tags];
}

export default function AppGalleryPage() {
  const { apps, previews, error } = useGalleryApps();
  const { pins, togglePin } = useGalleryPins(apps);
  const [search, setSearch] = React.useState("");
  const [tag, setTag] = React.useState("");
  const [pinnedOnly, setPinnedOnly] = React.useState(false);
  const entries = (apps ?? []).map(app => ({ app, tags: tagsFor(app, previews[app.deploymentId]) }));
  const tags = [...new Set(entries.flatMap(entry => entry.tags))].sort();
  const query = search.trim().toLowerCase();
  const visible = entries.filter(({ app, tags }) =>
    (!pinnedOnly || pins.includes(app.id)) && (!tag || tags.includes(tag))
    && [app.name, app.description ?? "", ...tags].some(value => value.toLowerCase().includes(query)));
  const pinned = visible.filter(({ app }) => pins.includes(app.id));
  const unpinned = visible.filter(({ app }) => !pins.includes(app.id));

  const renderCard = ({ app, tags }: typeof entries[number]) => {
    const preview = previews[app.deploymentId];
    const plots = app.plots?.slice(0, 2) ?? [];
    const isPinned = pins.includes(app.id);
    return <article className="gallery-glass relative flex min-w-0 flex-col rounded-3xl p-3" key={app.id}>
      <Link to={"/app/" + app.id} className="group flex flex-1 flex-col rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-700">
        <div aria-hidden="true" ref={element => { if (element) element.inert = true; }}
          className={`pointer-events-none grid h-[250px] overflow-hidden rounded-2xl bg-[#edf5fc] text-slate-900 sm:h-[290px] ${plots.length > 1 && preview ? "grid-cols-2 divide-x divide-slate-300/70" : ""}`}>
          {preview && plots.length ? plots.map(plot => <div key={plot.id} className="flex min-h-0 min-w-0 flex-col overflow-hidden px-1 pt-3">
            <p className="truncate px-3 text-xs font-medium text-slate-600">{plot.name}</p>
            <DeploymentPlot plot={plot} deployment={preview.deployment} data={preview.data} transparent compact />
          </div>) : <div className="grid place-content-center justify-items-center gap-3 text-sm text-slate-600">
            <LuChartNoAxesCombined size={32} />
            {plots.length && preview === undefined ? "Loading preview…" : "Preview unavailable"}
          </div>}
        </div>
        <div className="flex flex-1 flex-col px-3 pb-3 pt-4">
          <h3 className="pr-10 text-xl font-semibold leading-tight text-slate-900">{app.name}</h3>
          {app.description && <p className="mt-2 text-sm leading-relaxed text-slate-600">{app.description}</p>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {tags.map(value => <span key={value} className="rounded-full border border-sky-300/60 bg-sky-100/80 px-2.5 py-1 text-xs text-sky-900">{value}</span>)}
            </div>
            <span className="ml-auto inline-flex items-center gap-1.5 text-sm font-medium text-cyan-800 group-hover:text-slate-900">
              Open app <LuArrowUpRight aria-hidden="true" />
            </span>
          </div>
        </div>
      </Link>
      <button type="button" aria-label={`Pin ${app.name}`} aria-pressed={isPinned} title={isPinned ? "Unpin app" : "Pin app"}
        className={`gallery-control absolute right-5 top-5 grid h-10 w-10 place-items-center rounded-full shadow-md ${isPinned ? "gallery-control-active" : ""}`}
        onClick={() => togglePin(app.id)}><LuPin aria-hidden="true" className={isPinned ? "fill-current" : ""} /></button>
    </article>;
  };

  return <div className="flex h-dvh bg-[#eff8fc]">
    <Sidebar page="home" />
    <main className="gallery-preview min-w-0 flex-1 overflow-auto text-slate-800">
      <div className="relative mx-auto max-w-[1500px] px-5 pb-12 pt-6 sm:px-10 lg:px-14">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to="/apps" className="gallery-control rounded-full px-4 py-2 text-sm">App Builder <LuArrowUpRight className="ml-1 inline" /></Link>
        </div>
        <header className="gallery-hero relative isolate my-7 overflow-hidden rounded-3xl border border-sky-300/60 px-6 py-10 sm:px-10 sm:py-12">
          <div className="gallery-orbit" aria-hidden="true"><span /></div>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">App Gallery</h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600 sm:text-base">Browse your dashboards and pin the apps you use most.</p>
        </header>
        <div className="grid gap-7 lg:grid-cols-[205px_minmax(0,1fr)]">
          <aside aria-label="Gallery filters" className="gallery-glass self-start rounded-2xl p-4">
            <label className="gallery-control mb-4 flex items-center gap-2 rounded-xl px-3 py-2.5 focus-within:border-cyan-700">
              <LuSearch aria-hidden="true" className="shrink-0" />
              <input type="search" aria-label="Search apps" placeholder="Search apps" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-500"
                value={search} onChange={event => setSearch(event.target.value)} />
            </label>
            <button type="button" aria-pressed={pinnedOnly} className={`gallery-control flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm ${pinnedOnly ? "gallery-control-active" : ""}`}
              onClick={() => setPinnedOnly(!pinnedOnly)}><LuPin aria-hidden="true" /> Pinned only</button>
            {tags.length > 0 && <div className="mt-5 border-t border-sky-200/70 pt-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-medium text-sky-900"><LuTags aria-hidden="true" /> Tags</h2>
              <div className="flex flex-wrap gap-2">
                {["", ...tags].map(value => <button key={value} type="button" aria-pressed={tag === value}
                  className={`gallery-control rounded-full px-2.5 py-1 text-xs ${tag === value ? "gallery-control-active" : ""}`}
                  onClick={() => setTag(value)}>{value || "All tags"}</button>)}
              </div>
            </div>}
          </aside>
          <div>
            {error && <p role="alert" className="mb-4 text-sm text-rose-800">{error}</p>}
            {!apps && !error && <p role="status" className="text-sm text-slate-600">Loading apps…</p>}
            {apps && !apps.length && <EmptyList title="No apps yet. Build an app from a deployment." />}
            {apps && apps.length > 0 && !visible.length && <p className="gallery-glass rounded-2xl p-5 text-sm text-slate-800">
              {pinnedOnly ? "No pinned apps match these filters." : "No apps match these filters."}
            </p>}
            {pinned.length > 0 && <section className="mb-7">
              <h2 className="mb-3 flex items-center gap-2 text-xl font-semibold"><LuPin className="text-cyan-800" /> Pinned apps</h2>
              <div className="grid gap-4 xl:grid-cols-2">{pinned.map(renderCard)}</div>
            </section>}
            {!pinnedOnly && unpinned.length > 0 && <section>
              <h2 className="mb-3 text-xl font-semibold">{pinned.length ? "More apps" : "All apps"}</h2>
              <div className="grid gap-4 xl:grid-cols-2">{unpinned.map(renderCard)}</div>
            </section>}
          </div>
        </div>
      </div>
    </main>
  </div>;
}
