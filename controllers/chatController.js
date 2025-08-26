
const Conversation = require('../models/Conversation');
const FAQ = require('../models/FAQ');
const UploadedFile = require('../models/UploadedFile');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const pdf = require('pdf-parse');

// Generate a unique session ID
const generateSessionId = () => {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
};

// Get or create conversation
exports.getOrCreateConversation = async (req, res) => {
  try {
    let { sessionId } = req.body;
    
    if (!sessionId) {
      sessionId = generateSessionId();
      const newConversation = new Conversation({ sessionId, messages: [] });
      await newConversation.save();
      return res.json({ sessionId, messages: [] });
    }
    
    const conversation = await Conversation.findOne({ sessionId });
    if (!conversation) {
      const newConversation = new Conversation({ sessionId, messages: [] });
      await newConversation.save();
      return res.json({ sessionId, messages: [] });
    }
    
    res.json({ sessionId, messages: conversation.messages });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Extract text from PDF file
const extractTextFromPDF = async (filePath) => {
  try {
    console.log('Extracting text from PDF:', filePath);
    const dataBuffer = fs.readFileSync(filePath);
    const data = await pdf(dataBuffer);
    console.log('PDF text extraction successful, characters:', data.text.length);
    return data.text;
  } catch (error) {
    console.error('Error extracting text from PDF:', error);
    throw new Error('Failed to extract text from PDF');
  }
};

// Extract text from TXT file
const extractTextFromTXT = (filePath) => {
  try {
    console.log('Reading text from TXT file:', filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    console.log('TXT file reading successful, characters:', content.length);
    return content;
  } catch (error) {
    console.error('Error reading text file:', error);
    throw new Error('Failed to read text file');
  }
};

// Upload and process file
exports.uploadFile = async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }
    
    console.log('File upload received:', {
      originalName: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      sessionId: sessionId
    });
    
    let textContent = '';
    const filePath = req.file.path;
    
    try {
      // Extract text based on file type
      if (req.file.mimetype === 'application/pdf') {
        textContent = await extractTextFromPDF(filePath);
      } else if (req.file.mimetype === 'text/plain') {
        textContent = extractTextFromTXT(filePath);
      } else {
        // Delete the file if it's not supported
        fs.unlinkSync(filePath);
        return res.status(400).json({ error: 'Unsupported file type. Please upload PDF or TXT files.' });
      }
      
      console.log('Text content extracted successfully, length:', textContent.length);
      
    } catch (extractionError) {
      // Clean up the uploaded file if extraction fails
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      return res.status(500).json({ error: `Failed to process file: ${extractionError.message}` });
    }
    
    // Save file info to database with extracted text
    const uploadedFile = new UploadedFile({
      filename: req.file.filename,
      originalName: req.file.originalname,
      path: filePath,
      size: req.file.size,
      mimeType: req.file.mimetype,
      textContent: textContent,
      sessionId: sessionId
    });
    
    await uploadedFile.save();
    
    console.log('File saved to database successfully:', uploadedFile._id);
    
    res.json({ 
      success: true, 
      message: 'File uploaded and processed successfully',
      filename: req.file.originalname,
      fileId: uploadedFile._id,
      textLength: textContent.length
    });
    
  } catch (error) {
    console.error('File upload error:', error);
    
    // Clean up uploaded file if it exists
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ error: 'Failed to upload and process file' });
  }
};

// Get uploaded files for session
exports.getUploadedFiles = async (req, res) => {
  try {
    const { sessionId } = req.params;
    
    const files = await UploadedFile.find({ sessionId }).sort({ uploadedAt: -1 });
    
    res.json(files);
  } catch (error) {
    console.error('Error fetching files:', error);
    res.status(500).json({ error: 'Failed to fetch files' });
  }
};

// Get specific file content
exports.getFileContent = async (req, res) => {
  try {
    const { fileId } = req.params;
    
    const file = await UploadedFile.findById(fileId);
    
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }
    
    res.json({
      filename: file.originalName,
      content: file.textContent,
      uploadedAt: file.uploadedAt
    });
  } catch (error) {
    console.error('Error fetching file content:', error);
    res.status(500).json({ error: 'Failed to fetch file content' });
  }
};

// Send message to AI with file context
exports.sendMessage = async (req, res) => {
  try {
    const { sessionId, message } = req.body;
    
    if (!sessionId || !message) {
      return res.status(400).json({ error: 'Session ID and message are required' });
    }
    
    // Find conversation
    let conversation = await Conversation.findOne({ sessionId });
    if (!conversation) {
      conversation = new Conversation({ sessionId, messages: [] });
    }
    
    // Add user message to conversation
    conversation.messages.push({
      text: message,
      sender: 'user',
      timestamp: new Date()
    });
    
    // First check if we have a matching FAQ
    const faqs = await FAQ.find({});
    let faqMatch = null;
    
    for (const faq of faqs) {
      if (message.toLowerCase().includes(faq.question.toLowerCase())) {
        faqMatch = faq.answer;
        break;
      }
    }
    
    let botResponse;
    let usedFileContext = false;
    
    if (faqMatch) {
      // Use FAQ answer if found
      botResponse = faqMatch;
    } else {
      // Check if we have uploaded files for context
      const uploadedFiles = await UploadedFile.find({ sessionId });
      
      if (uploadedFiles.length > 0) {
        usedFileContext = true;
        let fileContext = 'I have these uploaded files available:\n';
        
        uploadedFiles.forEach((file, index) => {
          fileContext += `File ${index + 1}: ${file.originalName} (${file.mimeType}, ${Math.ceil(file.size / 1024)}KB)\n`;
        });
        
        fileContext += '\nPlease answer questions based on the content of these files when relevant.\n\n';
        
        // Use DEEPSEEK API with file context
        try {
          const response = await axios.post('https://api.deepseek.com/v1/chat/completions', {
            model: 'deepseek-chat',
            messages: [
              {
                role: 'system',
                content: `You are a helpful customer support assistant. ${fileContext}Use the uploaded files content to answer questions when appropriate. If the user asks about file content, provide detailed answers based on the files.`
              },
              {
                role: 'user',
                content: `I have uploaded these files: ${uploadedFiles.map(f => f.originalName).join(', ')}. My question: ${message}`
              }
            ],
            max_tokens: 1000,
            temperature: 0.7,
            stream: false
          }, {
            headers: {
              'Authorization': 'Bearer sk-0ee285909da64a0d94f9c2e5aabd2e63',
              'Content-Type': 'application/json'
            },
            timeout: 20000
          });
          
          botResponse = response.data.choices[0].message.content;
        } catch (error) {
          console.error('DeepSeek API error:', error.response?.data || error.message);
          botResponse = "I'm having trouble processing your request with the uploaded files. Please try again.";
        }
      } else {
        // No files uploaded, use regular response
        try {
          const response = await axios.post('https://api.deepseek.com/v1/chat/completions', {
            model: 'deepseek-chat',
            messages: [
              {
                role: 'system',
                content: 'You are a helpful, friendly customer support assistant. Provide clear and helpful responses.'
              },
              {
                role: 'user',
                content: message
              }
            ],
            max_tokens: 500,
            temperature: 0.7,
            stream: false
          }, {
            headers: {
              'Authorization': 'Bearer sk-0ee285909da64a0d94f9c2e5aabd2e63',
              'Content-Type': 'application/json'
            },
            timeout: 15000
          });
          
          botResponse = response.data.choices[0].message.content;
        } catch (error) {
          console.error('DeepSeek API error:', error.response?.data || error.message);
          botResponse = "I'm having trouble connecting to the support system. Please try again later.";
        }
      }
    }
    
    // Add bot response to conversation
    conversation.messages.push({
      text: botResponse,
      sender: 'bot',
      timestamp: new Date(),
      isFromFAQ: !!faqMatch,
      usedFileContext: usedFileContext
    });
    
    await conversation.save();
    
    res.json({ 
      response: botResponse, 
      sessionId,
      isFromFAQ: !!faqMatch,
      usedFileContext: usedFileContext
    });
  } catch (error) {
    console.error('Server error in sendMessage:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

// Test AI connection
exports.testAI = async (req, res) => {
  try {
    const response = await axios.post('https://api.deepseek.com/v1/chat/completions', {
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: 'Hello, are you working?' }],
      max_tokens: 50
    }, {
      headers: {
        'Authorization': 'Bearer sk-0ee285909da64a0d94f9c2e5aabd2e63',
        'Content-Type': 'application/json'
      }
    });
    
    res.json({ 
      success: true, 
      message: 'DeepSeek API is working correctly',
      response: response.data.choices[0].message.content
    });
  } catch (error) {
    console.error('DeepSeek test error:', error.response?.data || error.message);
    res.status(500).json({ 
      error: 'DeepSeek API test failed',
      details: error.response?.data || error.message 
    });
  }
};

// Test file processing
exports.testFileProcessing = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided for testing' });
    }
    
    let extractedText = '';
    const filePath = req.file.path;
    
    if (req.file.mimetype === 'application/pdf') {
      extractedText = await extractTextFromPDF(filePath);
    } else if (req.file.mimetype === 'text/plain') {
      extractedText = extractTextFromTXT(filePath);
    } else {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'Unsupported file type for testing' });
    }
    
    // Clean up test file
    fs.unlinkSync(filePath);
    
    res.json({
      success: true,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      textLength: extractedText.length,
      preview: extractedText.substring(0, 200) + '...'
    });
    
  } catch (error) {
    console.error('File processing test error:', error);
    
    // Clean up file if it exists
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ error: 'File processing test failed: ' + error.message });
  }
};









// const Conversation = require('../models/Conversation');
// const FAQ = require('../models/FAQ');
// const UploadedFile = require('../models/UploadedFile');
// const axios = require('axios');
// const fs = require('fs');
// const pdf = require('pdf-parse');

// // Generate a unique session ID
// const generateSessionId = () => {
//   return Math.random().toString(36).substring(2) + Date.now().toString(36);
// };

// // Extract text from PDF file
// const extractTextFromPDF = async (filePath) => {
//   try {
//     const dataBuffer = fs.readFileSync(filePath);
//     const data = await pdf(dataBuffer);
//     return data.text;
//   } catch (error) {
//     console.error('Error extracting text from PDF:', error);
//     throw new Error('Failed to extract text from PDF');
//   }
// };

// // Extract text from TXT file
// const extractTextFromTXT = (filePath) => {
//   try {
//     return fs.readFileSync(filePath, 'utf8');
//   } catch (error) {
//     console.error('Error reading text file:', error);
//     throw new Error('Failed to read text file');
//   }
// };

// // Upload and process file
// exports.uploadFile = async (req, res) => {
//   try {
//     const { sessionId } = req.body;
    
//     if (!req.file) {
//       return res.status(400).json({ error: 'No file uploaded' });
//     }
    
//     if (!sessionId) {
//       return res.status(400).json({ error: 'Session ID is required' });
//     }
    
//     let textContent = '';
//     const filePath = req.file.path;
    
//     try {
//       // Extract text based on file type
//       if (req.file.mimetype === 'application/pdf') {
//         textContent = await extractTextFromPDF(filePath);
//       } else if (req.file.mimetype === 'text/plain') {
//         textContent = extractTextFromTXT(filePath);
//       } else {
//         fs.unlinkSync(filePath);
//         return res.status(400).json({ error: 'Unsupported file type. Please upload PDF or TXT files.' });
//       }
//     } catch (extractionError) {
//       if (fs.existsSync(filePath)) {
//         fs.unlinkSync(filePath);
//       }
//       return res.status(500).json({ error: `Failed to process file: ${extractionError.message}` });
//     }
    
//     // Save file info to database with extracted text
//     const uploadedFile = new UploadedFile({
//       filename: req.file.filename,
//       originalName: req.file.originalname,
//       path: filePath,
//       size: req.file.size,
//       mimeType: req.file.mimetype,
//       textContent: textContent,
//       sessionId: sessionId
//     });
    
//     await uploadedFile.save();
    
//     res.json({ 
//       success: true, 
//       message: 'File uploaded and processed successfully',
//       filename: req.file.originalname,
//       fileId: uploadedFile._id,
//       textLength: textContent.length
//     });
    
//   } catch (error) {
//     console.error('File upload error:', error);
//     if (req.file && req.file.path && fs.existsSync(req.file.path)) {
//       fs.unlinkSync(req.file.path);
//     }
//     res.status(500).json({ error: 'Failed to upload and process file' });
//   }
// };

// // Get uploaded files for session
// exports.getUploadedFiles = async (req, res) => {
//   try {
//     const { sessionId } = req.params;
//     const files = await UploadedFile.find({ sessionId }).sort({ uploadedAt: -1 });
//     res.json(files);
//   } catch (error) {
//     console.error('Error fetching files:', error);
//     res.status(500).json({ error: 'Failed to fetch files' });
//   }
// };

// // Get specific file content
// exports.getFileContent = async (req, res) => {
//   try {
//     const { fileId } = req.params;
//     const file = await UploadedFile.findById(fileId);
    
//     if (!file) {
//       return res.status(404).json({ error: 'File not found' });
//     }
    
//     res.json({
//       filename: file.originalName,
//       content: file.textContent,
//       uploadedAt: file.uploadedAt
//     });
//   } catch (error) {
//     console.error('Error fetching file content:', error);
//     res.status(500).json({ error: 'Failed to fetch file content' });
//   }
// };

// // AI Response Generator with multiple fallbacks
// const generateAIResponse = async (message, context = '') => {
//   const openaiApiKey = process.env.OPENAI_API_KEY;
  
//   // Try OpenAI first if API key is available
//   if (openaiApiKey && openaiApiKey.startsWith('sk-')) {
//     try {
//       const response = await axios.post('https://api.openai.com/v1/chat/completions', {
//         model: 'gpt-3.5-turbo',
//         messages: [
//           {
//             role: 'system',
//             content: 'You are a helpful customer support assistant. ' + context
//           },
//           {
//             role: 'user',
//             content: message
//           }
//         ],
//         max_tokens: 500,
//         temperature: 0.7
//       }, {
//         headers: {
//           'Authorization': `Bearer ${openaiApiKey}`,
//           'Content-Type': 'application/json'
//         },
//         timeout: 10000
//       });
      
//       return response.data.choices[0].message.content;
//     } catch (error) {
//       console.error('OpenAI API error:', error.response?.data || error.message);
//       // Fall through to next method
//     }
//   }
  
//   // If OpenAI fails or no API key, use local response generation
//   return generateLocalResponse(message, context);
// };

// // Local response generator as fallback
// const generateLocalResponse = (message, context = '') => {
//   // Simple keyword-based responses
//   const responses = {
//     'hello': 'Hello! How can I help you today?',
//     'hi': 'Hi there! What can I assist you with?',
//     'help': 'I\'m here to help! Please tell me what you need assistance with.',
//     'thank': 'You\'re welcome! Is there anything else I can help with?',
//     'bye': 'Goodbye! Have a great day!',
//     'node': 'Node.js is a JavaScript runtime built on Chrome\'s V8 JavaScript engine.',
//     'react': 'React is a JavaScript library for building user interfaces.',
//     'mongo': 'MongoDB is a NoSQL document-oriented database program.',
//     'express': 'Express.js is a web application framework for Node.js.',
//     'mern': 'MERN stands for MongoDB, Express.js, React.js, and Node.js - a popular full-stack JavaScript framework.'
//   };
  
//   // Check for keywords in the message
//   const lowerMessage = message.toLowerCase();
//   for (const [keyword, response] of Object.entries(responses)) {
//     if (lowerMessage.includes(keyword)) {
//       return response;
//     }
//   }
  
//   // Default response if no keywords matched
//   return 'I understand you\'re asking about something. Could you please provide more details so I can assist you better?';
// };

// // Send message to AI with file context
// exports.sendMessage = async (req, res) => {
//   try {
//     const { sessionId, message } = req.body;
    
//     if (!sessionId || !message) {
//       return res.status(400).json({ error: 'Session ID and message are required' });
//     }
    
//     // Find conversation
//     let conversation = await Conversation.findOne({ sessionId });
//     if (!conversation) {
//       conversation = new Conversation({ sessionId, messages: [] });
//     }
    
//     // Add user message to conversation
//     conversation.messages.push({
//       text: message,
//       sender: 'user',
//       timestamp: new Date()
//     });
    
//     // First check if we have a matching FAQ
//     const faqs = await FAQ.find({});
//     let faqMatch = null;
    
//     for (const faq of faqs) {
//       if (message.toLowerCase().includes(faq.question.toLowerCase())) {
//         faqMatch = faq.answer;
//         break;
//       }
//     }
    
//     let botResponse;
    
//     if (faqMatch) {
//       // Use FAQ answer if found
//       botResponse = faqMatch;
//     } else {
//       // Check if we have uploaded files for context
//       const uploadedFiles = await UploadedFile.find({ sessionId });
      
//       let fileContext = '';
//       if (uploadedFiles.length > 0) {
//         fileContext = 'The user has uploaded some files. ';
//         uploadedFiles.forEach((file, index) => {
//           fileContext += `File ${index + 1}: ${file.originalName}. `;
//         });
//         fileContext += 'Please consider this information when responding. ';
//       }
      
//       // Generate AI response
//       botResponse = await generateAIResponse(message, fileContext);
//     }
    
//     // Add bot response to conversation
//     conversation.messages.push({
//       text: botResponse,
//       sender: 'bot',
//       timestamp: new Date(),
//       isFromFAQ: !!faqMatch
//     });
    
//     await conversation.save();
    
//     res.json({ 
//       response: botResponse, 
//       sessionId,
//       isFromFAQ: !!faqMatch
//     });
    
//   } catch (error) {
//     console.error('Server error in sendMessage:', error);
//     res.status(500).json({ error: 'Internal server error' });
//   }
// };

// // Test AI connection
// exports.testAI = async (req, res) => {
//   try {
//     const openaiApiKey = process.env.OPENAI_API_KEY;
    
//     if (openaiApiKey && openaiApiKey.startsWith('sk-')) {
//       const response = await axios.post('https://api.openai.com/v1/chat/completions', {
//         model: 'gpt-3.5-turbo',
//         messages: [{ role: 'user', content: 'Hello, are you working?' }],
//         max_tokens: 50
//       }, {
//         headers: {
//           'Authorization': `Bearer ${openaiApiKey}`,
//           'Content-Type': 'application/json'
//         }
//       });
      
//       return res.json({ 
//         success: true, 
//         message: 'OpenAI API is working correctly',
//         response: response.data.choices[0].message.content
//       });
//     }
    
//     // If no OpenAI API key, test local response
//     const localResponse = generateLocalResponse('test');
//     res.json({ 
//       success: true, 
//       message: 'Local response system is working',
//       response: localResponse
//     });
    
//   } catch (error) {
//     console.error('API test error:', error.response?.data || error.message);
//     res.json({ 
//       success: true, 
//       message: 'Using local response system (API not available)',
//       response: 'Local response system is active and working.'
//     });
//   }
// };