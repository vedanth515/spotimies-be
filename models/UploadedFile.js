const mongoose = require('mongoose');

const uploadedFileSchema = new mongoose.Schema({
  filename: {
    type: String,
    required: true
  },
  originalName: {
    type: String,
    required: true
  },
  path: {
    type: String,
    required: true
  },
  size: {
    type: Number,
    required: true
  },
  mimeType: {
    type: String,
    required: true
  },
  textContent: {
    type: String,
    default: ''
  },
  uploadedAt: {
    type: Date,
    default: Date.now
  },
  sessionId: {
    type: String,
    required: true
  }
});

// Create index for better performance
uploadedFileSchema.index({ sessionId: 1, uploadedAt: -1 });

module.exports = mongoose.model('UploadedFile', uploadedFileSchema);