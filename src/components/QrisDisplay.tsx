import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { buildDynamicQris, extractQrisMerchantName, isSafeHttpsUrl } from '../lib/qris';
import { formatCurrency } from '../lib/permissions';

interface QrisDisplayProps {
  qrisPayload?: string;
  qrisMerchantName?: string;
  qrisImageUrl?: string;
  amount: number;
  currency: 'IDR' | 'USD' | 'SGD';
  fallbackName: string;
  size?: number;
}

export function QrisDisplay({
  qrisPayload,
  qrisMerchantName,
  qrisImageUrl,
  amount,
  currency,
  fallbackName,
  size = 240,
}: QrisDisplayProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [renderError, setRenderError] = useState<string>('');

  const dynamicPayload = useMemo(() => {
    if (!qrisPayload || !qrisPayload.trim()) return null;
    return buildDynamicQris(qrisPayload, amount);
  }, [qrisPayload, amount]);

  const merchantLabel = useMemo(() => {
    if (qrisMerchantName?.trim()) return qrisMerchantName.trim();
    return extractQrisMerchantName(qrisPayload) || fallbackName;
  }, [qrisMerchantName, qrisPayload, fallbackName]);

  const safeImageUrl = useMemo(
    () => (isSafeHttpsUrl(qrisImageUrl) ? qrisImageUrl!.trim() : ''),
    [qrisImageUrl],
  );

  useEffect(() => {
    let active = true;
    if (!dynamicPayload) {
      setDataUrl('');
      setRenderError('');
      return;
    }
    QRCode.toDataURL(dynamicPayload, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B1120',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!active) return;
        setDataUrl(url);
        setRenderError('');
      })
      .catch(() => {
        if (!active) return;
        setRenderError('Gagal merender kode QRIS.');
        setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [dynamicPayload, size]);

  if (dynamicPayload) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col items-center text-slate-900">
        <div className="w-full flex items-center justify-between pb-2.5 mb-3 border-b border-slate-200">
          <span className="text-xs font-extrabold tracking-widest text-rose-600">QRIS</span>
          <span className="text-[11px] font-medium text-slate-500">Dinamis · Nominal Otomatis</span>
        </div>
        <p className="text-sm font-semibold text-center text-slate-900 leading-snug mb-2">
          {merchantLabel}
        </p>
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`Kode QRIS ${merchantLabel}`}
            width={size}
            height={size}
            className="rounded-md bg-white max-w-full h-auto"
          />
        ) : renderError ? (
          <p className="text-xs text-rose-600 py-8">{renderError}</p>
        ) : (
          <div
            className="bg-slate-100 rounded-md animate-pulse"
            style={{ width: size, height: size }}
          />
        )}
        <div className="mt-3 text-center">
          <p className="text-[11px] text-slate-500">Total Pembayaran</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatCurrency(amount, currency)}
          </p>
        </div>
        <p className="text-[10px] text-slate-400 text-center mt-2">
          Pindai menggunakan GoPay, OVO, DANA, ShopeePay, BCA, Mandiri, BRI, atau aplikasi bank berlogo QRIS.
        </p>
      </div>
    );
  }

  if (safeImageUrl) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col items-center text-slate-900">
        <div className="w-full flex items-center justify-between pb-2.5 mb-3 border-b border-slate-200">
          <span className="text-xs font-extrabold tracking-widest text-rose-600">QRIS</span>
          <span className="text-[11px] font-medium text-slate-500">Statis</span>
        </div>
        <p className="text-sm font-semibold text-center text-slate-900 leading-snug mb-2">
          {merchantLabel}
        </p>
        <img
          src={safeImageUrl}
          alt={`QRIS ${merchantLabel}`}
          referrerPolicy="no-referrer"
          className="rounded-md bg-white max-w-full max-h-72 object-contain border border-slate-100"
        />
        <div className="mt-3 text-center">
          <p className="text-[11px] text-slate-500">Masukkan Nominal Manual</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatCurrency(amount, currency)}
          </p>
        </div>
      </div>
    );
  }

  return null;
}
