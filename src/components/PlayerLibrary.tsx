import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Play, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { movePlaylistTrack, playlistQueue, setPlaylistTrack, type Playlist } from "@/lib/player-settings";

type LibraryTrack = { id: string; title: string; artist: string };
export function PlayerLibrary({ open, onClose, tracks, currentId, playlists, selectedId, onSelect, onChange, onPick, onAdd, onRemove, error, hiddenCount, onRestoreHidden }: {
  open: boolean; onClose: () => void; tracks: LibraryTrack[]; currentId?: string;
  playlists: Playlist[]; selectedId: string; onSelect: (id: string) => void;
  onChange: (playlists: Playlist[]) => void; onPick: (id: string) => void;
  onAdd: () => void; onRemove: (id: string) => void; error: string;
  hiddenCount: number; onRestoreHidden: () => void;
}) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [editing, setEditing] = useState(false);
  const playlist = playlists.find((p) => p.id === selectedId);
  const visible = editing && playlist ? tracks : playlistQueue(tracks, playlist);
  const update = (next: Playlist) => onChange(playlists.map((p) => p.id === next.id ? next : p));
  return <Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
    <DialogContent className="player-dialog flex flex-col gap-4" aria-describedby={undefined}>
      <DialogTitle>Music library</DialogTitle>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <Select value={selectedId} onValueChange={(id) => { onSelect(id); setEditing(false); setRenaming(false); }}>
          <SelectTrigger aria-label="Playlist" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All music</SelectItem>{playlists.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
        </Select>
        <Button size="icon" variant="outline" onClick={onAdd} title="Import music" aria-label="Import music"><Plus /></Button>
      </div>
      <form className="flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        if (renaming && playlist) update({ ...playlist, name: name.trim() });
        else { const id = crypto.randomUUID(); onChange([...playlists, { id, name: name.trim(), trackIds: [] }]); onSelect(id); setEditing(true); }
        setName(""); setRenaming(false);
      }}>
        <Input aria-label={renaming ? "Playlist name" : "New playlist name"} placeholder={renaming ? "Playlist name" : "New playlist"} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" size="icon" disabled={!name.trim()} aria-label={renaming ? "Save playlist name" : "Create playlist"} title={renaming ? "Save name" : "Create playlist"}>{renaming ? <Save /> : <Plus />}</Button>
      </form>
      {playlist && <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <Button variant={editing ? "default" : "outline"} size="sm" onClick={() => setEditing(!editing)}>{editing ? <Check /> : <Plus />}{editing ? "Done" : "Add songs"}</Button>
        <Button variant="ghost" size="icon" title="Rename playlist" aria-label="Rename playlist" onClick={() => { setName(playlist.name); setRenaming(true); }}><Pencil /></Button>
        <Button variant="ghost" size="icon" title="Delete playlist" aria-label="Delete playlist" onClick={() => { onChange(playlists.filter((p) => p.id !== playlist.id)); onSelect("all"); setEditing(false); setRenaming(false); setName(""); }}><Trash2 /></Button>
        <span className="ml-auto text-xs text-muted-foreground">{playlistQueue(tracks, playlist).length} songs</span>
      </div>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!visible.length && <p className="py-8 text-center text-sm text-muted-foreground">{tracks.length ? "No songs in this playlist." : "No music yet."}</p>}
        {visible.map((t, i) => <div key={t.id} className={`flex items-center gap-1 border-b border-border py-2 ${t.id === currentId ? "text-primary" : "text-foreground"}`}>
          {editing && playlist ? <label className="flex min-w-0 flex-1 items-center gap-3 py-2"><input type="checkbox" className="size-5 accent-primary" aria-label={`Include ${t.title}`} checked={playlist.trackIds.includes(t.id)} onChange={(e) => update(setPlaylistTrack(playlist, t.id, e.target.checked))} /><span className="min-w-0"><span className="block truncate text-sm">{t.title}</span><span className="block truncate text-xs text-muted-foreground">{t.artist}</span></span></label> : <>
            <Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start whitespace-normal px-2 py-3 text-left" aria-label={`Play ${t.title}`} onClick={() => onPick(t.id)}><Play /><span className="min-w-0"><span className="block truncate">{t.title}</span><span className="block truncate text-xs text-muted-foreground">{t.artist}</span></span></Button>
            {playlist && <div className="flex flex-col"><Button variant="ghost" size="icon" aria-label={`Move ${t.title} up`} title="Move up" disabled={i === 0} onClick={() => update(movePlaylistTrack(playlist, t.id, -1))}><ArrowUp /></Button><Button variant="ghost" size="icon" aria-label={`Move ${t.title} down`} title="Move down" disabled={i === visible.length - 1} onClick={() => update(movePlaylistTrack(playlist, t.id, 1))}><ArrowDown /></Button></div>}
            <Button variant="ghost" size="icon" aria-label={`Remove ${t.title}`} title={playlist ? "Remove from playlist" : "Remove from library"} onClick={() => playlist ? update(setPlaylistTrack(playlist, t.id, false)) : onRemove(t.id)}><Trash2 /></Button>
          </>}
        </div>)}
      </div>
      {!playlist && hiddenCount > 0 && <Button variant="ghost" size="sm" className="self-start text-muted-foreground" onClick={onRestoreHidden}>Bring back {hiddenCount} hidden {hiddenCount === 1 ? "song" : "songs"}</Button>}
    </DialogContent>
  </Dialog>;
}