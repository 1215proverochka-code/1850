import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

interface AnalyzePhotoBody {
  imageBase64?: unknown;
  mimeType?: unknown;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '12mb' }));

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post('/api/analyze-photo', async (req, res) => {
    try {
      const body = req.body as AnalyzePhotoBody;
      const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';

      if (!rawBase64) {
        res.status(400).json({ error: 'Не передано изображение для распознавания.' });
        return;
      }

      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
        res.status(400).json({ error: 'Неподдерживаемый формат изображения. Используйте JPEG, PNG или WebP.' });
        return;
      }

      const base64Clean = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      if (base64Clean.length > 14_000_000) {
        res.status(413).json({ error: 'Изображение слишком большое. Попробуйте уменьшить размер фото.' });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'API-ключ Gemini не настроен. Добавьте GEMINI_API_KEY в Settings > Secrets для распознавания по фото.',
        });
        return;
      }

      const promptText = [
        'You are reading measurements from a photo of an 18650 lithium-ion battery tester (e.g. green PCB with TFT LCD showing V, A, W, mAh, mR, mWh, STA/MODE) and a numbered 18650 cell.',
        'IMPORTANT: The photo may be rotated 90, 180, or 270 degrees. Mentally orient the LCD text and the battery sleeve upright before reading any digits.',
        'Extract all clearly visible values into JSON:',
        '- cellNumber: Look very carefully at the cylindrical 18650 battery cell inside the black battery holder (or next to the tester). Handwritten marker digits (e.g. "2", "1", "14" drawn in blue/black ink directly on the light-blue or colored wrap) are often rotated 90 or 180 degrees (upside down relative to the printed factory text). Read the handwritten marker digit carefully in all orientations, or convert Russian words ("прописью", e.g. "один", "два", "второй", "пять") to digits ("1", "2", "5"). If it is a custom label like "А2", return it as-is. Ignore factory printed warning text ("AWARNING", "Disfiguring...") and extract ONLY the handwritten cell number.',
        '- mr: Internal resistance in milliohms (next to "mR" or "mΩ", e.g. "00039 mR" -> 39).',
        '- voltage: Main live battery voltage in Volts (the large yellow/top voltage readout ending in "V", e.g. "4.16V" -> 4.16). Ignore "STOP: 3.4V" cutoff threshold.',
        '- w: Power in Watts (ending in "W", e.g. "1.79W" or "1.99W" -> 1.79 or 1.99).',
        '- a: Current in Amperes (ending in "A", e.g. "0.43A" or "0.48A" -> 0.43 or 0.48).',
        '- mah: Capacity in mAh (ending in "mAh", e.g. "00800mAh" -> 800, "00671mAh" -> 671).',
        '- mwh: Energy in mWh (ending in "mWh", e.g. "03321mWh" -> 3321, "02784mWh" -> 2784).',
        '- testerMode: Status/mode shown on screen if visible (e.g. "CHG", "DSC", "DONE").',
        '- notes: Brief Russian summary of what was read (e.g. "АКБ №2, режим CHG, 800 мАч").',
        'Only return values that are actually readable on the image. Use null if a value is absent or unreadable.',
      ].join('\n');

      const generateRequestConfig = (modelName: string) => ({
        model: modelName,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Clean,
              },
            },
            { text: promptText },
          ],
        },
        config: {
          abortSignal: AbortSignal.timeout(22000),
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cellNumber: {
                type: Type.STRING,
                nullable: true,
                description: 'Serial number written on the 18650 cell sleeve, e.g. "2"',
              },
              mr: {
                type: Type.NUMBER,
                nullable: true,
                description: 'Internal resistance in mR / mOhm',
              },
              voltage: {
                type: Type.NUMBER,
                nullable: true,
                description: 'Main live cell voltage in Volts',
              },
              w: {
                type: Type.NUMBER,
                nullable: true,
                description: 'Power in Watts',
              },
              a: {
                type: Type.NUMBER,
                nullable: true,
                description: 'Current in Amperes',
              },
              mah: {
                type: Type.NUMBER,
                nullable: true,
                description: 'Capacity in mAh',
              },
              mwh: {
                type: Type.NUMBER,
                nullable: true,
                description: 'Energy in mWh',
              },
              testerMode: {
                type: Type.STRING,
                nullable: true,
                description: 'Mode or status shown on the tester LCD (e.g. CHG, DSC)',
              },
              notes: {
                type: Type.STRING,
                nullable: true,
                description: 'Short Russian summary of recognized data',
              },
            },
          },
        },
      });

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastError: unknown = null;
      const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      for (let i = 0; i < models.length; i++) {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        try {
          response = await ai.models.generateContent(generateRequestConfig(models[i]));
          break;
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const name = err instanceof Error ? err.name : '';
          const isTransient =
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('429') ||
            name === 'TimeoutError' ||
            name === 'AbortError' ||
            msg.includes('aborted');
          if (!isTransient) {
            throw err;
          }
        }
      }

      if (!response) {
        throw lastError ?? new Error('503 UNAVAILABLE');
      }

      const rawText = (response.text ?? '{}').trim();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Не удалось разобрать ответ распознавания. Попробуйте сделать более чёткое фото.' });
        return;
      }

      res.json({
        cellNumber: typeof parsed.cellNumber === 'string' ? parsed.cellNumber.trim() : parsed.cellNumber != null ? String(parsed.cellNumber) : null,
        mr: typeof parsed.mr === 'number' && Number.isFinite(parsed.mr) ? parsed.mr : null,
        voltage: typeof parsed.voltage === 'number' && Number.isFinite(parsed.voltage) ? parsed.voltage : null,
        w: typeof parsed.w === 'number' && Number.isFinite(parsed.w) ? parsed.w : null,
        a: typeof parsed.a === 'number' && Number.isFinite(parsed.a) ? parsed.a : null,
        mah: typeof parsed.mah === 'number' && Number.isFinite(parsed.mah) ? parsed.mah : null,
        mwh: typeof parsed.mwh === 'number' && Number.isFinite(parsed.mwh) ? parsed.mwh : null,
        testerMode: typeof parsed.testerMode === 'string' ? parsed.testerMode.trim() : null,
        notes: typeof parsed.notes === 'string' ? parsed.notes.trim() : null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : '';
      if (name === 'TimeoutError' || name === 'AbortError' || message.includes('aborted')) {
        res.status(504).json({
          error: 'Превышено время ожидания распознавания. Попробуйте повторить скан.',
        });
        return;
      }
      console.error('Photo analysis error:', message);
      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
        res.status(403).json({
          error: 'Ошибка доступа к Gemini API. Проверьте ключ в панели Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Превышен лимит запросов к API распознавания. Повторите попытку чуть позже.',
        });
        return;
      }
      if (message.includes('UNAVAILABLE') || message.includes('503')) {
        res.status(503).json({
          error: 'Сервис распознавания временно перегружен. Нажмите «Повторить скан» через пару секунд.',
        });
        return;
      }
      if (message.includes('NOT_FOUND') || message.includes('404')) {
        res.status(502).json({
          error: 'Модель распознавания недоступна. Проверьте настройки API.',
        });
        return;
      }
      res.status(500).json({
        error: 'Не удалось распознать фото. Попробуйте сделать более чёткий снимок и повторить скан.',
      });
    }
  });

  app.post('/api/analyze-table-photo', async (req, res) => {
    try {
      const body = req.body as AnalyzePhotoBody;
      const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';

      if (!rawBase64) {
        res.status(400).json({ error: 'Не передано изображение таблицы для распознавания.' });
        return;
      }

      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
        res.status(400).json({ error: 'Неподдерживаемый формат изображения. Используйте JPEG, PNG или WebP.' });
        return;
      }

      const base64Clean = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      if (base64Clean.length > 14_000_000) {
        res.status(413).json({ error: 'Изображение слишком большое. Попробуйте уменьшить размер фото.' });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'API-ключ Gemini не настроен. Добавьте GEMINI_API_KEY в Settings > Secrets для распознавания по фото.',
        });
        return;
      }

      const tablePromptText = [
        'You are extracting a multi-row table of 18650 lithium-ion battery measurements from a photo of a handwritten paper notebook or printed log sheet.',
        'IMPORTANT: The photo may be rotated 90, 180, or 270 degrees. Mentally orient the page upright so column headers are at the top before reading any row.',
        'Look carefully at every column header (e.g. №, MR, V1, V2, W, W1, W2, A, A1, A2, mAh, MAh, mWh, MWh) and align every cell vertically under its exact column.',
        'Rules for each row:',
        '- Scan EVERY numbered row from top to bottom! Include partially filled rows even if only ONE measurement cell (such as MR alone, like row №2 with MR = 39) is written.',
        '- Skip ONLY rows where ALL measurement columns (MR, V1, V2, W, A, mAh, mWh) are completely blank.',
        '- Replace decimal commas with dots (e.g. "4,16" -> 4.16, "0,50" -> 0.50, "0,12" -> 0.12).',
        '- cellNumber: The battery serial number in the № column (digits like "1", "2", or Russian words "прописью" converted to digits).',
        '- mr: Internal resistance in milliohms. If a cell contains a slash separating two readings like "46/60", put the first value (46) into mr and record "второй MR: 60" in notes.',
        '- v1: Voltage in column V1 (or start voltage).',
        '- v2: Voltage in column V2 (or end voltage).',
        '- w: Power in Watts (column W, W1, or W2).',
        '- a: Current in Amperes (column A, A1, or A2) — inspect carefully next to column W.',
        '- mah: Capacity in mAh (column mAh / MAh).',
        '- mwh: Energy in mWh (column mWh / MWh).',
        '- notes: Optional short Russian note (under 30 chars) for any extra detail in that row (e.g. second split value like "второй MR: 60").',
        'Return strictly valid JSON object with keys: {"detectedColumns": string[], "summary": string|null, "rows": [{"cellNumber": string|null, "mr": number|null, "v1": number|null, "v2": number|null, "w": number|null, "a": number|null, "mah": number|null, "mwh": number|null, "notes": string|null}]}.',
        'Stop immediately after the last filled row (max 40 rows, never repeat or pad blank rows).',
      ].join('\n');

      const generateTableRequest = (modelName: string) => ({
        model: modelName,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Clean,
              },
            },
            { text: tablePromptText },
          ],
        },
        config: {
          abortSignal: AbortSignal.timeout(22000),
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
        },
      });

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastError: unknown = null;
      const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      for (let i = 0; i < models.length; i++) {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        try {
          response = await ai.models.generateContent(generateTableRequest(models[i]));
          break;
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const name = err instanceof Error ? err.name : '';
          console.warn(`[analyze-table-photo] ${models[i]} attempt failed:`, name, msg);
          const isTransient =
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('429') ||
            name === 'TimeoutError' ||
            name === 'AbortError' ||
            msg.includes('aborted');
          if (!isTransient) {
            throw err;
          }
        }
      }

      if (!response) {
        throw lastError ?? new Error('503 UNAVAILABLE');
      }

      const rawText = (response.text ?? '{}').trim();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Не удалось разобрать таблицу с фото. Попробуйте сделать более чёткий снимок.' });
        return;
      }

      const toNumOrNull = (val: unknown): number | null =>
        typeof val === 'number' && Number.isFinite(val) ? val : null;

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const rows = rawRows
        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
        .map((row) => ({
          cellNumber:
            typeof row.cellNumber === 'string'
              ? row.cellNumber.trim()
              : row.cellNumber != null
              ? String(row.cellNumber)
              : null,
          mr: toNumOrNull(row.mr),
          v1: toNumOrNull(row.v1),
          v2: toNumOrNull(row.v2),
          w: toNumOrNull(row.w),
          a: toNumOrNull(row.a),
          mah: toNumOrNull(row.mah),
          mwh: toNumOrNull(row.mwh),
          notes: typeof row.notes === 'string' && row.notes.trim() ? row.notes.trim() : null,
        }))
        .filter(
          (row) =>
            row.mr !== null ||
            row.v1 !== null ||
            row.v2 !== null ||
            row.w !== null ||
            row.a !== null ||
            row.mah !== null ||
            row.mwh !== null
        );

      res.json({
        rows,
        detectedColumns: Array.isArray(parsed.detectedColumns)
          ? parsed.detectedColumns.filter((c): c is string => typeof c === 'string')
          : [],
        summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : '';
      if (name === 'TimeoutError' || name === 'AbortError' || message.includes('aborted')) {
        res.status(504).json({
          error: 'Превышено время ожидания распознавания таблицы. Попробуйте повторить скан.',
        });
        return;
      }
      console.error('Table photo analysis error:', message);
      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
        res.status(403).json({
          error: 'Ошибка доступа к Gemini API. Проверьте ключ в панели Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Превышен лимит запросов к API распознавания. Повторите попытку чуть позже.',
        });
        return;
      }
      if (message.includes('UNAVAILABLE') || message.includes('503')) {
        res.status(503).json({
          error: 'Сервис распознавания временно перегружен. Нажмите «Повторить скан» через пару секунд.',
        });
        return;
      }
      res.status(500).json({
        error: 'Не удалось распознать таблицу на фото. Сделайте снимок ровнее и при хорошем освещении.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
