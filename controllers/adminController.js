const FAQ = require('../models/FAQ');

// Get all FAQs
exports.getFAQs = async (req, res) => {
  try {
    const faqs = await FAQ.find().sort({ createdAt: -1 });
    res.json(faqs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Add new FAQ
exports.addFAQ = async (req, res) => {
  try {
    const { question, answer, category } = req.body;
    
    if (!question || !answer) {
      return res.status(400).json({ error: 'Question and answer are required' });
    }
    
    const newFAQ = new FAQ({
      question,
      answer,
      category: category || 'General'
    });
    
    await newFAQ.save();
    res.status(201).json(newFAQ);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Update FAQ
exports.updateFAQ = async (req, res) => {
  try {
    const { id } = req.params;
    const { question, answer, category } = req.body;
    
    const updatedFAQ = await FAQ.findByIdAndUpdate(
      id,
      { question, answer, category },
      { new: true, runValidators: true }
    );
    
    if (!updatedFAQ) {
      return res.status(404).json({ error: 'FAQ not found' });
    }
    
    res.json(updatedFAQ);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Delete FAQ
exports.deleteFAQ = async (req, res) => {
  try {
    const { id } = req.params;
    
    const deletedFAQ = await FAQ.findByIdAndDelete(id);
    
    if (!deletedFAQ) {
      return res.status(404).json({ error: 'FAQ not found' });
    }
    
    res.json({ message: 'FAQ deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};