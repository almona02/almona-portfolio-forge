import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocked = vi.hoisted(() => ({
  signedUrl: vi.fn(),
  upload: vi.fn(),
  visits: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ order: mocked.visits }) }) }),
    storage: {
      from: () => ({ createSignedUrl: mocked.signedUrl, upload: mocked.upload }),
    },
  },
}))

import { serviceContractApi } from './serviceContractApi'

describe('AS-001 private service visit media client', () => {
  beforeEach(() => vi.resetAllMocks())

  it('requests five-minute scoped URLs for object keys and legacy references', async () => {
    mocked.visits.mockResolvedValue({ data: [{
      id: 'visit',
      photos: ['visit/current.png',
        'https://fixture.invalid/storage/v1/object/public/service-visit-photos/old%20photo.png',
        'https://fixture.invalid/other-bucket/image.png'],
    }], error: null })
    mocked.signedUrl.mockResolvedValueOnce({ data: { signedUrl: 'https://fixture.invalid/signed/current' }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'access denied' } })

    const [visit] = await serviceContractApi.listVisits('contract')

    expect(mocked.signedUrl.mock.calls).toEqual([['visit/current.png', 300], ['old photo.png', 300]])
    expect(visit.photos).toEqual(['https://fixture.invalid/signed/current'])
  })

  it('uses a new visit-scoped key after interrupted upload and returns only a successful object key', async () => {
    mocked.upload.mockResolvedValueOnce({ error: new Error('connection interrupted') })
      .mockResolvedValueOnce({ error: null })
    const image = new File(['synthetic'], 'photo.png', { type: 'image/png' })

    await expect(serviceContractApi.uploadPhoto('visit', image)).rejects.toThrow('connection interrupted')
    const uploaded = await serviceContractApi.uploadPhoto('visit', image)

    expect(uploaded).toMatch(/^visit\/[a-f0-9-]+\.png$/)
    expect(mocked.upload.mock.calls[0][0]).not.toBe(uploaded)
    expect(mocked.upload).toHaveBeenLastCalledWith(uploaded, image, { upsert: false })
  })
})
