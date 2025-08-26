const express = require('express');
const router = express.Router();
const { getFAQs, addFAQ, updateFAQ, deleteFAQ } = require('../controllers/adminController');

router.get('/faqs', getFAQs);
router.post('/faqs', addFAQ);
router.put('/faqs/:id', updateFAQ);
router.delete('/faqs/:id', deleteFAQ);

module.exports = router;