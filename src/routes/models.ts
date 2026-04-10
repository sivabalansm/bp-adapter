import { Router } from 'express'
import type { ModelsResponse } from '../types'

const MODELS_CREATED_AT = 1700000000

export function createModelsRouter(): Router {
  const router = Router()

  router.get('/models', (_req, res) => {
    const response: ModelsResponse = {
      object: 'list',
      data: [
        {
          id: 'botpress',
          object: 'model',
          created: MODELS_CREATED_AT,
          owned_by: 'botpress',
        },
      ],
    }
    res.json(response)
  })

  return router
}
