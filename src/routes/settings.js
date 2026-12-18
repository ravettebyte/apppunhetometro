'use strict';

const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const settings = await db.read(state => {
      const item = state.userSettings.find(entry => entry.userId === req.user.id);
      return item ? Object.fromEntries(
        Object.entries(item).filter(([key]) => key !== 'userId' && key !== 'updated_at')
      ) : {};
    });
    res.json({ settings });
  } catch (error) {
    next(error);
  }
});

router.patch('/', async (req, res, next) => {
  const parsed = z.object({
    theme: z.enum(['system', 'light', 'dark']).optional(),
    navLayout: z.enum(['side', 'top']).optional(),
    soundEnabled: z.boolean().optional(),
    animationEnabled: z.boolean().optional(),
    largeText: z.boolean().optional(),
    highContrast: z.boolean().optional(),
    chartType: z.enum(['bars', 'pie', 'line', 'day']).optional(),
    gaugeType: z.enum(['pointer', 'ring', 'bar']).optional(),
    consentVersion: z.string().max(32).nullable().optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  try {
    await db.update(state => {
      const settings = state.userSettings.find(item => item.userId === req.user.id);
      if (!settings) return;
      const fieldMap = {
        theme: 'theme',
        navLayout: 'nav_layout',
        soundEnabled: 'sound_enabled',
        animationEnabled: 'animation_enabled',
        largeText: 'large_text',
        highContrast: 'high_contrast',
        chartType: 'chart_type',
        gaugeType: 'gauge_type'
      };
      for (const [input, stored] of Object.entries(fieldMap)) {
        if (parsed.data[input] !== undefined) settings[stored] = parsed.data[input];
      }
      if (parsed.data.consentVersion !== undefined && parsed.data.consentVersion !== null) {
        settings.consent_version = parsed.data.consentVersion;
        settings.consented_at = new Date().toISOString();
      }
      settings.updated_at = new Date().toISOString();
    });
    res.json({ message: 'Configurações atualizadas.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
