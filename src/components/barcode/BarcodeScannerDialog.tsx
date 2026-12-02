import { useEffect, useRef, useState } from 'react';
import { BarcodeFormat, BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Camera, Check, Flashlight, Keyboard, RefreshCw, ScanLine } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

function playScanChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    /* audio optional */
  }
}

export function BarcodeScannerDialog({
  open,
  onOpenChange,
  onConfirm,
  onManualEntry,
  idPrefix = 'barcode-scanner',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (code: string) => void;
  onManualEntry?: () => void;
  idPrefix?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);

  const [scanned, setScanned] = useState<string | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scanSession, setScanSession] = useState(0);

  useEffect(() => {
    if (!open || scanned) return;

    let cancelled = false;

    const reader = new BrowserMultiFormatReader(undefined, {
      delayBetweenScanAttempts: 150,
      delayBetweenScanSuccess: 600,
    });
    reader.possibleFormats = [
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.ITF,
      BarcodeFormat.QR_CODE,
      BarcodeFormat.DATA_MATRIX,
    ];

    const start = async () => {
      try {
        // Wait a frame so Radix Portal mounts the <video> element
        await new Promise((r) => requestAnimationFrame(r));
        if (cancelled) return;
        setStarting(true);
        setCamError(null);

        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access requires HTTPS or localhost.');
        }
        if (!videoRef.current) return;

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          videoRef.current,
          (result) => {
            if (cancelled || !result) return;
            const text = result.getText().trim();
            if (!text) return;
            navigator.vibrate?.(45);
            playScanChime();
            controlsRef.current?.stop();
            controlsRef.current = null;
            setScanned(text);
          },
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setStarting(false);

        if (controls.switchTorch) {
          try {
            const stream = videoRef.current?.srcObject as MediaStream | null;
            const track = stream?.getVideoTracks?.()[0];
            const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
            setTorchSupported(Boolean(caps?.torch));
          } catch {
            setTorchSupported(false);
          }
        }
      } catch (err) {
        if (cancelled) return;
        setStarting(false);
        const msg = err instanceof Error ? err.message : '';
        if (/permission|denied|notallowed/i.test(msg)) {
          setCamError('Camera permission was denied. Allow camera access in browser settings or type the barcode manually.');
        } else if (/notfound|device/i.test(msg)) {
          setCamError('No camera was found on this device. You can type the barcode manually.');
        } else {
          setCamError(msg || 'Could not start the camera. You can type the barcode manually.');
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [open, scanned, scanSession]);

  const toggleTorch = async () => {
    if (!controlsRef.current?.switchTorch) return;
    const next = !torchOn;
    try {
      await controlsRef.current.switchTorch(next);
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      controlsRef.current?.stop();
      controlsRef.current = null;
      setScanned(null);
      setCamError(null);
      setTorchOn(false);
      setTorchSupported(false);
    }
    onOpenChange(nextOpen);
  };

  const rescan = () => {
    setTorchOn(false);
    setScanned(null);
    setScanSession((n) => n + 1);
  };

  return (
    <Dialog
      id={`${idPrefix}-dialog`}
      open={open}
      onOpenChange={handleOpenChange}
      title="Scan barcode"
      description="Hold the piece's tag steady inside the teal frame. Supports Code-128, EAN-13 and QR."
      className="sm:w-[min(34rem,calc(100vw-2rem))]"
      footer={
        scanned ? (
          <>
            <Button id={`${idPrefix}-rescan`} type="button" variant="secondary" onClick={rescan}>
              <RefreshCw /> Scan again
            </Button>
            <Button
              id={`${idPrefix}-confirm`}
              type="button"
              onClick={() => {
                onConfirm(scanned);
                handleOpenChange(false);
              }}
            >
              <Check /> Use barcode
            </Button>
          </>
        ) : (
          <>
            {onManualEntry && (
              <Button
                id={`${idPrefix}-manual`}
                type="button"
                variant="secondary"
                onClick={() => {
                  handleOpenChange(false);
                  onManualEntry();
                }}
              >
                <Keyboard /> Type manually
              </Button>
            )}
            <Button id={`${idPrefix}-cancel`} type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
          </>
        )
      }
    >
      {scanned ? (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-6 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-teal-200">
            <ScanLine className="size-6" />
          </span>
          <p className="label-caps mt-4 text-teal-600">Detected barcode</p>
          <p className="tabular mt-2 break-all rounded-xl border border-line bg-white px-4 py-3 font-mono text-xl font-semibold tracking-wider text-teal-800">
            {scanned}
          </p>
          <p className="mt-2.5 text-sm text-ink-soft">Confirm this matches the physical jewellery tag before continuing.</p>
        </div>
      ) : camError ? (
        <div className="rounded-2xl border border-line bg-teal-50/60 p-6 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
            <Camera className="size-5" />
          </span>
          <p className="mt-4 text-sm leading-relaxed text-teal-800">{camError}</p>
        </div>
      ) : (
        <div className=" relative overflow-hidden rounded-2xl border border-teal-200 bg-teal-50">
          <div className="relative aspect-[4/3] w-full overflow-hidden bg-teal-50">
            <video
              ref={videoRef}
              id={`${idPrefix}-video`}
              muted
              playsInline
              autoPlay
              className="size-full object-cover"
            />

            {/* Light frosted framing guide — zero dark overlays */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="relative h-36 w-full max-w-xs rounded-2xl ring-2 ring-teal-500 shadow-[0_0_0_9999px_rgba(255,255,255,0.52)]">
                <span className="absolute -left-0.5 -top-0.5 size-5 rounded-tl-2xl border-l-4 border-t-4 border-teal-600" />
                <span className="absolute -right-0.5 -top-0.5 size-5 rounded-tr-2xl border-r-4 border-t-4 border-teal-600" />
                <span className="absolute -bottom-0.5 -left-0.5 size-5 rounded-bl-2xl border-b-4 border-l-4 border-teal-600" />
                <span className="absolute -bottom-0.5 -right-0.5 size-5 rounded-br-2xl border-b-4 border-r-4 border-teal-600" />
                <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 bg-teal-500/80" />
              </div>
            </div>

            {starting && (
              <div className="absolute inset-0 grid place-items-center bg-white/85 backdrop-blur-xs">
                <p className="text-sm font-medium text-teal-700">Starting rear camera…</p>
              </div>
            )}

            {torchSupported && (
              <button
                id={`${idPrefix}-torch`}
                type="button"
                onClick={toggleTorch}
                aria-pressed={torchOn}
                className="absolute right-3 top-3 inline-flex h-11 items-center gap-1.5 rounded-full border border-teal-200 bg-white/95 px-3.5 text-xs font-medium text-teal-700 shadow-soft transition hover:bg-teal-50"
              >
                <Flashlight className="size-4" />
                {torchOn ? 'Torch on' : 'Torch'}
              </button>
            )}
          </div>
          <p className="border-t border-teal-100 bg-white px-4 py-2.5 text-center text-xs text-ink-soft">
            Align barcode horizontally inside the window
          </p>
        </div>
      )}
    </Dialog>
  );
}
