'use strict';

const { randomUUID } = require('node:crypto');
const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const activityKind = z.enum(['so', 'alguem', 'video', 'transou']);
const activitySchema = z.object({
  occurredAt: z.string().datetime(),
  kind: activityKind.optional(),
  kinds: z.array(activityKind).min(1).max(4)
    .refine(kinds => new Set(kinds).size === kinds.length, 'Ações duplicadas.').optional(),
  orgasmLevel: z.enum(['pouco', 'muito']).nullable().optional(),
  privateLink: z.string().url().max(2048).nullable().optional(),
  privateNote: z.string().max(5000).nullable().optional(),
  participantIds: z.array(z.string().uuid()).max(50)
    .refine(ids => new Set(ids).size === ids.length, 'Participantes duplicados.').default([])
});

function requestedKinds(data) {
  return data.kinds || (data.kind ? [data.kind] : []);
}

router.get('/', async (req, res, next) => {
  try {
    const activities = await db.read(state => {
      const activeGroups = new Set(state.groupMembers
        .filter(item => item.userId === req.user.id && item.status === 'active')
        .map(item => item.groupId));
      return state.activities
        .filter(item => item.ownerId === req.user.id || activeGroups.has(item.groupId))
        .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
        .slice(0, 500)
        .map(activity => {
          const participants = state.activityParticipants
            .filter(participant => participant.activityId === activity.id)
            .map(participant => ({
              memberId: participant.memberId,
              displayName: state.users.find(user => user.id === participant.memberId)?.displayName || '',
              status: participant.status
            }));
          const kinds = [...new Set(
            Array.isArray(activity.kinds) && activity.kinds.length
              ? activity.kinds
              : activity.kind ? [activity.kind] : []
          )];
          if (participants.filter(participant => participant.status === 'accepted').length + 1 >= 3 &&
              !kinds.includes('orgia')) {
            kinds.push('orgia');
          }
          return {
            id: activity.id,
            owner_id: activity.ownerId,
            occurred_at: activity.occurredAt,
            kind: activity.kind,
            kinds,
            orgasm_level: activity.orgasmLevel,
            private_link: activity.ownerId === req.user.id ? activity.privateLink : null,
            private_note: activity.ownerId === req.user.id ? activity.privateNote : null,
            created_at: activity.createdAt,
            participants
          };
        });
    });
    res.json({ activities });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req, res, next) => {
  const parsed = activitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  const kinds = requestedKinds(parsed.data);
  if (!kinds.length) return res.status(400).json({ error: 'Selecione pelo menos uma ação.' });
  try {
    const activity = await db.update(state => {
      const membership = state.groupMembers.find(item =>
        item.userId === req.user.id && item.status === 'active'
      );
      const groupId = membership?.groupId || null;
      if (parsed.data.participantIds.length && !groupId) {
        const conflict = new Error('É necessário participar de um grupo para convidar participantes.');
        conflict.status = 409;
        throw conflict;
      }
      if (parsed.data.participantIds.includes(req.user.id)) {
        const invalid = new Error('Não é possível convidar a própria conta.');
        invalid.status = 400;
        throw invalid;
      }
      const activeMemberIds = new Set(state.groupMembers
        .filter(item => item.groupId === groupId && item.status === 'active')
        .map(item => item.userId));
      if (parsed.data.participantIds.some(id => !activeMemberIds.has(id))) {
        const invalid = new Error('Todos os participantes devem pertencer ao seu grupo ativo.');
        invalid.status = 400;
        throw invalid;
      }
      const now = new Date().toISOString();
      const record = {
        id: randomUUID(),
        ownerId: req.user.id,
        groupId,
        occurredAt: parsed.data.occurredAt,
        kind: kinds[0],
        kinds,
        orgasmLevel: parsed.data.orgasmLevel ?? null,
        privateLink: parsed.data.privateLink ?? null,
        privateNote: parsed.data.privateNote ?? null,
        createdAt: now,
        updatedAt: now
      };
      state.activities.push(record);
      for (const memberId of parsed.data.participantIds) {
        state.activityParticipants.push({
          activityId: record.id,
          memberId,
          invitedBy: req.user.id,
          status: 'pending',
          respondedAt: null
        });
      }
      return {
        id: record.id, owner_id: record.ownerId, occurred_at: record.occurredAt,
        kind: record.kind, kinds: record.kinds, orgasm_level: record.orgasmLevel,
        private_link: record.privateLink, private_note: record.privateNote
      };
    });
    res.status(201).json({ activity });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

router.post('/:id/participants/:memberId/respond', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const memberId = z.string().uuid().safeParse(req.params.memberId);
  const parsed = z.object({ status: z.enum(['accepted', 'declined']) }).safeParse(req.body);
  if (!id.success || !memberId.success || !parsed.success) {
    return res.status(400).json({ error: 'Dados inválidos.' });
  }
  if (memberId.data !== req.user.id) {
    return res.status(403).json({ error: 'Só é possível responder ao próprio convite.' });
  }
  try {
    const invitation = await db.update(state => {
      const activity = state.activities.find(item => item.id === id.data);
      const isActiveMember = state.groupMembers.some(item =>
        item.groupId === activity?.groupId &&
        item.userId === req.user.id &&
        item.status === 'active'
      );
      if (!activity || !isActiveMember) return null;
      const participant = state.activityParticipants.find(item =>
        item.activityId === activity.id &&
        item.memberId === req.user.id &&
        item.status === 'pending'
      );
      if (!participant) return null;
      participant.status = parsed.data.status;
      participant.respondedAt = new Date().toISOString();
      return { activity_id: activity.id, status: participant.status };
    });
    if (!invitation) return res.status(404).json({ error: 'Convite pendente não encontrado.' });
    res.json({ invitation });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  const parsed = activitySchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  try {
    const record = await db.update(state => {
      const activity = state.activities.find(item =>
        item.id === id.data && item.ownerId === req.user.id
      );
      if (!activity) return null;
      for (const field of ['occurredAt', 'orgasmLevel', 'privateLink', 'privateNote']) {
        if (parsed.data[field] !== undefined) {
          activity[field] = parsed.data[field];
        }
      }
      if (parsed.data.kinds !== undefined) {
        activity.kinds = [...parsed.data.kinds];
        activity.kind = activity.kinds[0];
      } else if (parsed.data.kind !== undefined) {
        activity.kind = parsed.data.kind;
        activity.kinds = [parsed.data.kind];
      }
      if (parsed.data.participantIds !== undefined) {
        if (parsed.data.participantIds.includes(req.user.id)) {
          const invalid = new Error('Não é possível convidar a própria conta.');
          invalid.status = 400;
          throw invalid;
        }
        const activeMemberIds = new Set(state.groupMembers
          .filter(item => item.groupId === activity.groupId && item.status === 'active')
          .map(item => item.userId));
        if (parsed.data.participantIds.length && (
          !activity.groupId ||
          !state.groupMembers.some(item =>
            item.groupId === activity.groupId &&
            item.userId === req.user.id &&
            item.status === 'active'
          )
        )) {
          const conflict = new Error('É necessário participar do grupo ativo para convidar participantes.');
          conflict.status = 409;
          throw conflict;
        }
        if (parsed.data.participantIds.some(memberId => !activeMemberIds.has(memberId))) {
          const invalid = new Error('Todos os participantes devem pertencer ao grupo ativo do registro.');
          invalid.status = 400;
          throw invalid;
        }
        const participants = state.activityParticipants.filter(item =>
          item.activityId === activity.id
        );
        const selected = new Set(parsed.data.participantIds);
        state.activityParticipants = state.activityParticipants.filter(item =>
          item.activityId !== activity.id || selected.has(item.memberId)
        );
        for (const memberId of selected) {
          if (!participants.some(item => item.memberId === memberId)) {
            state.activityParticipants.push({
              activityId: activity.id,
              memberId,
              invitedBy: req.user.id,
              status: 'pending',
              respondedAt: null
            });
          }
        }
      }
      activity.updatedAt = new Date().toISOString();
      return {
        id: activity.id, occurred_at: activity.occurredAt, kind: activity.kind,
        kinds: activity.kinds || [activity.kind],
        orgasm_level: activity.orgasmLevel, private_link: activity.privateLink,
        private_note: activity.privateNote
      };
    });
    if (!record) return res.status(404).json({ error: 'Registro não encontrado.' });
    res.json({ activity: record });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

router.delete('/:id', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const deleted = await db.update(state => {
      const index = state.activities.findIndex(item =>
        item.id === id.data && item.ownerId === req.user.id
      );
      if (index < 0) return false;
      state.activities.splice(index, 1);
      state.activityParticipants = state.activityParticipants.filter(item => item.activityId !== id.data);
      return true;
    });
    if (!deleted) return res.status(404).json({ error: 'Registro não encontrado.' });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

module.exports = router;
