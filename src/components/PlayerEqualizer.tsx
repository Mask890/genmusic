import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { EQ_LABELS, EQ_PRESETS, TUNINGS, STANDARD_TUNING, tuningNote } from "@/lib/player-settings";

export function PlayerEqualizer({ open, onClose, enabled, gains, onChange, tuning, onTuningChange }: {
  open: boolean; onClose: () => void; enabled: boolean; gains: number[];
  onChange: (enabled: boolean, gains: number[]) => void;
  tuning: number; onTuningChange: (tuning: number) => void;
}) {
  const preset = Object.keys(EQ_PRESETS).find((name) => EQ_PRESETS[name].every((gain, i) => gain === gains[i])) ?? "Custom";
  return <Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
    <DialogContent className="player-dialog" aria-describedby={undefined}>
      <DialogTitle>Equalizer &amp; tuning</DialogTitle>
      <div className="flex items-center justify-between"><label className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={enabled} onChange={(e) => onChange(e.target.checked, gains)} />Enable equalizer</label><Button variant="ghost" size="icon" title="Reset to flat" aria-label="Reset equalizer" onClick={() => onChange(enabled, EQ_PRESETS.Flat)}><RotateCcw /></Button></div>
      <Select value={preset} onValueChange={(name) => { const values = EQ_PRESETS[name]; if (values) onChange(true, [...values]); }}><SelectTrigger aria-label="Equalizer preset"><SelectValue /></SelectTrigger><SelectContent>{Object.keys(EQ_PRESETS).map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}<SelectItem value="Custom" disabled>Custom</SelectItem></SelectContent></Select>
      <div className="space-y-4 py-2">{EQ_LABELS.map((label, i) => <div key={label} className="space-y-2"><div className="flex justify-between text-xs"><span>{label}</span><span className="font-mono text-accent">{gains[i] > 0 ? "+" : ""}{gains[i]} dB</span></div><Slider aria-label={label} min={-12} max={12} step={1} value={[gains[i]]} disabled={!enabled} onValueChange={([value]) => onChange(enabled, gains.map((gain, index) => index === i ? value : gain))} /></div>)}</div>
      <div className="space-y-2 border-t pt-4">
        <div className="text-sm">Tuning</div>
        <Select value={String(tuning)} onValueChange={(value) => onTuningChange(Number(value))}><SelectTrigger aria-label="Tuning"><SelectValue /></SelectTrigger><SelectContent>{TUNINGS.map((hz) => <SelectItem key={hz} value={String(hz)}>{hz === STANDARD_TUNING ? "Standard (440 Hz)" : `${hz} Hz`}</SelectItem>)}</SelectContent></Select>
        <p className="text-xs text-muted-foreground">{tuningNote(tuning)}</p>
      </div>
    </DialogContent>
  </Dialog>;
}