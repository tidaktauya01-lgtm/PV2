import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseProjectId = parsed.projectId || firebaseProjectId;
  } catch (err) {
    console.error('Failed to parse firebase-applet-config.json:', err);
  }
}

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

interface AuthedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AuthedRequest extends Request {
  user?: AuthedUser;
}

// Simple sliding-window rate limiter for AI endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests = 20, windowMs = 60_000) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const key = req.user?.uid || req.ip || 'anonymous';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan tunggu sebentar sebelum mencoba lagi.',
      });
    }
    bucket.count += 1;
    next();
  };
}

async function verifyFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token autentikasi diperlukan.' });
  }
  const token = authHeader.slice(7).trim();
  if (!token || !firebaseProjectId) {
    return res.status(401).json({ error: 'Konfigurasi autentikasi tidak tersedia.' });
  }
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${firebaseProjectId}`,
      audience: firebaseProjectId,
    });
    if (!payload.sub) {
      return res.status(401).json({ error: 'Token tidak memiliki identitas pengguna.' });
    }
    req.user = {
      uid: String(payload.sub),
      email: typeof payload.email === 'string' ? payload.email : '',
      emailVerified: Boolean(payload.email_verified),
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Sesi tidak valid atau telah kedaluwarsa. Silakan masuk kembali.' });
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const assistantSchema = z.object({
  question: z.string().trim().min(2).max(1500),
  tenantName: z.string().trim().max(120),
  roleName: z.string().trim().max(80),
  branchScopeLabel: z.string().trim().max(160),
  contextSummary: z.object({
    totalSalesRevenue: z.number().finite(),
    totalTransactions: z.number().finite(),
    totalExpenses: z.number().finite(),
    estimatedProfit: z.number().finite(),
    productCount: z.number().finite(),
    lowStockCount: z.number().finite(),
    lowStockItems: z.array(z.string().max(140)).max(15),
    topProducts: z.array(z.object({
      name: z.string().max(140),
      qty: z.number().finite(),
      revenue: z.number().finite(),
    })).max(10),
    branchPerformance: z.array(z.object({
      name: z.string().max(120),
      revenue: z.number().finite(),
      transactions: z.number().finite(),
    })).max(20),
    receivablesTotal: z.number().finite(),
    payablesTotal: z.number().finite(),
    customerCount: z.number().finite(),
    supplierCount: z.number().finite(),
    currency: z.string().max(10),
  }),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(2000),
      }),
    )
    .max(10)
    .optional(),
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'pv2-retail-api',
      timestamp: new Date().toISOString(),
    });
  });

  app.post(
    '/api/ai/assistant',
    verifyFirebaseAuth,
    rateLimit(20, 60_000),
    async (req: AuthedRequest, res: Response) => {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'Kunci API Gemini belum dikonfigurasi di server. Periksa panel Settings > Secrets.',
        });
      }

      const parsed = assistantSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Format permintaan tidak valid.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const { question, tenantName, roleName, branchScopeLabel, contextSummary, history } = parsed.data;

      const systemInstruction = [
        `Anda adalah PV2 Business Assistant untuk perusahaan "${tenantName}".`,
        `Pengguna saat ini memiliki peran: ${roleName}. Cakupan cabang: ${branchScopeLabel}.`,
        `ATURAN KETAT:`,
        `1. Jawab dalam Bahasa Indonesia yang profesional, ringkas, terstruktur, dan mudah dipahami pemilik bisnis non-teknis.`,
        `2. HANYA gunakan angka dan fakta yang benar-benar ada pada DATA PERUSAHAAN di bawah. DILARANG KERAS mengarang angka, persentase, atau fakta yang tidak tersedia.`,
        `3. Jika suatu metrik bernilai 0 atau data belum tersedia, nyatakan secara jujur bahwa data belum tersedia/belum tercatat.`,
        `4. Jika pengguna meminta tindakan yang mengubah data (hapus produk, ubah harga, buat jurnal, ubah stok), berikan rekomendasi langkah dan tekankan bahwa perubahan wajib dikonfirmasi manual oleh pengguna di modul terkait.`,
        `5. Gunakan format poin pendek yang mudah dibaca, hindari jargon teknis kode.`,
      ].join('\n');

      const dataContext = [
        `DATA PERUSAHAAN (Real-Time Snapshot — Mata uang: ${contextSummary.currency}):`,
        `- Total Penjualan Tercatat: ${contextSummary.totalSalesRevenue}`,
        `- Jumlah Transaksi: ${contextSummary.totalTransactions}`,
        `- Total Beban / Pengeluaran: ${contextSummary.totalExpenses}`,
        `- Estimasi Laba Operasional: ${contextSummary.estimatedProfit}`,
        `- Jumlah Produk Aktif: ${contextSummary.productCount}`,
        `- Jumlah Produk Stok Menipis: ${contextSummary.lowStockCount}`,
        `- Daftar Stok Menipis: ${contextSummary.lowStockItems.length ? contextSummary.lowStockItems.join(', ') : 'Tidak ada'}`,
        `- Produk Terlaris: ${contextSummary.topProducts.length ? contextSummary.topProducts.map((p) => `${p.name} (${p.qty} pcs, ${p.revenue})`).join('; ') : 'Belum ada transaksi'}`,
        `- Performa Cabang: ${contextSummary.branchPerformance.length ? contextSummary.branchPerformance.map((b) => `${b.name}: ${b.revenue} (${b.transactions} trx)`).join('; ') : 'Belum ada data cabang'}`,
        `- Total Piutang Pelanggan: ${contextSummary.receivablesTotal}`,
        `- Total Utang Supplier: ${contextSummary.payablesTotal}`,
        `- Jumlah Pelanggan: ${contextSummary.customerCount} | Jumlah Supplier: ${contextSummary.supplierCount}`,
      ].join('\n');

      const priorTranscript = (history || [])
        .map((m) => `${m.role === 'user' ? 'Pengguna' : 'Asisten'}: ${m.text}`)
        .join('\n');

      const promptInput = [
        dataContext,
        priorTranscript ? `\nRiwayat Percakapan Sebelumnya:\n${priorTranscript}` : '',
        `\nPertanyaan Pengguna:\n${question}`,
      ].join('\n');

      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: promptInput,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          store: false,
        });

        const reply = interaction.output_text?.trim();
        if (!reply) {
          return res.status(502).json({
            error: 'Asisten AI tidak mengembalikan jawaban. Silakan coba lagi.',
          });
        }

        return res.json({
          reply,
          generatedAt: new Date().toISOString(),
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi layanan AI.';
        console.error('AI assistant error:', message);
        if (message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
          return res.status(502).json({
            error: 'Kunci API Gemini tidak valid atau belum diizinkan. Periksa Settings > Secrets.',
          });
        }
        if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
          return res.status(429).json({
            error: 'Kuota layanan AI sedang penuh. Silakan coba beberapa saat lagi.',
          });
        }
        return res.status(500).json({ error: `Gagal memproses analisis AI: ${message}` });
      }
    },
  );

  // Unknown API route 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`PV2 Retail server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
