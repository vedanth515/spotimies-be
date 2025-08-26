

const express = require('express');
const router = express.Router();
const { 
  getOrCreateConversation, 
  sendMessage, 
  testAI,
  uploadFile,
  getUploadedFiles,
  getFileContent,
  testFileProcessing
} = require('../controllers/chatController');
const upload = require('../middleware/upload');

router.post('/conversation', getOrCreateConversation);
router.post('/message', sendMessage);
router.get('/test-ai', testAI);
router.post('/upload', upload.single('file'), uploadFile);
router.get('/files/:sessionId', getUploadedFiles);
router.get('/file-content/:fileId', getFileContent);
router.post('/test-file-processing', upload.single('file'), testFileProcessing);

module.exports = router;

