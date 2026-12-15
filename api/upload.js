const { handleUpload } = require('@vercel/blob/client');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const body = req.body;
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => ({
        allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'],
        maximumSizeInBytes: 100 * 1024 * 1024,
        addRandomSuffix: true,
        tokenPayload: JSON.stringify({ purpose: 'whya-tools-media' })
      }),
      onUploadCompleted: async ({ blob }) => {
        console.log('WHYA media upload completed:', blob.pathname);
      }
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('Blob upload token error:', error);
    return res.status(400).json({ error: error.message || 'Gagal menyiapkan upload' });
  }
};
