import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { initialJobs, defaultUsers, initialApplications, initialNotifications } from './src/data/initialData.js';
import { Job, JobApplication, EmailNotification, UserProfile } from './src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));

  // In-memory persistent data store during server runtime
  let jobs: Job[] = [...initialJobs];
  let users: Record<string, UserProfile> = { ...defaultUsers };
  let applications: JobApplication[] = [...initialApplications];
  let notifications: EmailNotification[] = [...initialNotifications];

  // ==========================================
  // API ROUTES
  // ==========================================

  // 1. Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', jobCount: jobs.length, appCount: applications.length });
  });

  // 2. GET /api/jobs (Search, filter, sort)
  app.get('/api/jobs', (req, res) => {
    const { search, location, category, jobType, experienceLevel, featured, employerId } = req.query;

    let filtered = [...jobs];

    if (search && typeof search === 'string') {
      const q = search.toLowerCase().trim();
      filtered = filtered.filter(
        j =>
          j.title.toLowerCase().includes(q) ||
          j.company.toLowerCase().includes(q) ||
          j.description.toLowerCase().includes(q) ||
          j.category.toLowerCase().includes(q) ||
          j.requirements.some(r => r.toLowerCase().includes(q))
      );
    }

    if (location && typeof location === 'string' && location !== 'All') {
      const loc = location.toLowerCase().trim();
      filtered = filtered.filter(j => j.location.toLowerCase().includes(loc));
    }

    if (category && typeof category === 'string' && category !== 'All') {
      filtered = filtered.filter(j => j.category.toLowerCase() === category.toLowerCase());
    }

    if (jobType && typeof jobType === 'string' && jobType !== 'All') {
      filtered = filtered.filter(j => j.type.toLowerCase() === jobType.toLowerCase());
    }

    if (experienceLevel && typeof experienceLevel === 'string' && experienceLevel !== 'All') {
      filtered = filtered.filter(j => j.experienceLevel.toLowerCase() === experienceLevel.toLowerCase());
    }

    if (featured === 'true') {
      filtered = filtered.filter(j => j.featured);
    }

    if (employerId && typeof employerId === 'string') {
      filtered = filtered.filter(j => j.employerId === employerId);
    }

    res.json(filtered);
  });

  // 3. GET /api/jobs/:id
  app.get('/api/jobs/:id', (req, res) => {
    const job = jobs.find(j => j.id === req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json(job);
  });

  // 4. POST /api/jobs (Create new job posting)
  app.post('/api/jobs', (req, res) => {
    const newJobData = req.body;
    if (!newJobData.title || !newJobData.company || !newJobData.description) {
      return res.status(400).json({ error: 'Title, company, and description are required' });
    }

    const newJob: Job = {
      id: `job-${Date.now()}`,
      title: newJobData.title,
      company: newJobData.company,
      logo: newJobData.logo || 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=120&auto=format&fit=crop&q=80',
      location: newJobData.location || 'Remote',
      type: newJobData.type || 'Full-time',
      category: newJobData.category || 'Engineering',
      salary: newJobData.salary || '$80,000 - $110,000',
      description: newJobData.description,
      requirements: newJobData.requirements || [],
      responsibilities: newJobData.responsibilities || [],
      benefits: newJobData.benefits || [],
      postedAt: new Date().toISOString(),
      employerId: newJobData.employerId || 'emp-1',
      status: 'active',
      featured: !!newJobData.featured,
      experienceLevel: newJobData.experienceLevel || 'Mid',
      applicantCount: 0
    };

    jobs.unshift(newJob);

    // Send email notification to employer about job posted
    const newNotif: EmailNotification = {
      id: `notif-${Date.now()}`,
      recipientEmail: 'sarah.jenkins@techflow.com',
      recipientName: newJobData.company,
      subject: `Job Posted Successfully: ${newJob.title}`,
      body: `Congratulations! Your job listing for "${newJob.title}" at ${newJob.company} is now live on the Job Board.\n\nCandidates can now view, search, and submit applications. You can manage applications in your Employer Dashboard.`,
      sentAt: new Date().toISOString(),
      read: false,
      type: 'job_posted',
      jobTitle: newJob.title
    };
    notifications.unshift(newNotif);

    res.status(201).json(newJob);
  });

  // 5. PUT /api/jobs/:id (Update job details or status)
  app.put('/api/jobs/:id', (req, res) => {
    const jobIndex = jobs.findIndex(j => j.id === req.params.id);
    if (jobIndex === -1) {
      return res.status(404).json({ error: 'Job not found' });
    }

    jobs[jobIndex] = {
      ...jobs[jobIndex],
      ...req.body,
      id: req.params.id // lock ID
    };

    res.json(jobs[jobIndex]);
  });

  // 6. DELETE /api/jobs/:id
  app.delete('/api/jobs/:id', (req, res) => {
    const initialLen = jobs.length;
    jobs = jobs.filter(j => j.id !== req.params.id);
    if (jobs.length === initialLen) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json({ success: true, id: req.params.id });
  });

  // 7. GET /api/applications (Filter by candidateId or employerId or jobId)
  app.get('/api/applications', (req, res) => {
    const { candidateId, employerId, jobId } = req.query;

    let result = [...applications];

    if (candidateId && typeof candidateId === 'string') {
      result = result.filter(a => a.candidateId === candidateId);
    }

    if (jobId && typeof jobId === 'string') {
      result = result.filter(a => a.jobId === jobId);
    }

    if (employerId && typeof employerId === 'string') {
      const employerJobIds = jobs.filter(j => j.employerId === employerId).map(j => j.id);
      result = result.filter(a => employerJobIds.includes(a.jobId));
    }

    res.json(result);
  });

  // 8. POST /api/applications (Submit job application)
  app.post('/api/applications', (req, res) => {
    const { jobId, candidateId, candidateName, candidateEmail, candidatePhone, coverLetter, resumeName, resumeDataUri } = req.body;

    const targetJob = jobs.find(j => j.id === jobId);
    if (!targetJob) {
      return res.status(404).json({ error: 'Job not found' });
    }

    // Check if candidate already applied to this job
    const existing = applications.find(a => a.jobId === jobId && a.candidateId === candidateId);
    if (existing) {
      return res.status(400).json({ error: 'You have already applied for this job opening.' });
    }

    const newApp: JobApplication = {
      id: `app-${Date.now()}`,
      jobId,
      jobTitle: targetJob.title,
      company: targetJob.company,
      candidateId: candidateId || 'user-candidate-1',
      candidateName: candidateName || 'Anonymous Applicant',
      candidateEmail: candidateEmail || 'applicant@example.com',
      candidatePhone: candidatePhone || '',
      coverLetter: coverLetter || '',
      resumeName: resumeName || 'Uploaded_Resume.pdf',
      resumeDataUri,
      status: 'Pending',
      appliedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    applications.unshift(newApp);

    // Increment job applicant count
    targetJob.applicantCount = (targetJob.applicantCount || 0) + 1;

    // Send confirmation email notification to candidate
    const candidateNotif: EmailNotification = {
      id: `notif-${Date.now()}-cand`,
      recipientEmail: newApp.candidateEmail,
      recipientName: newApp.candidateName,
      subject: `Application Confirmation: ${targetJob.title} at ${targetJob.company}`,
      body: `Hi ${newApp.candidateName},\n\nYour application for "${targetJob.title}" at ${targetJob.company} has been received successfully!\n\nCover Letter Summary:\n"${coverLetter ? coverLetter.slice(0, 120) + '...' : 'No cover letter attached'}"\n\nYou can track your application status anytime in your Candidate Dashboard.\n\nBest regards,\n${targetJob.company} Hiring Team`,
      sentAt: new Date().toISOString(),
      read: false,
      type: 'application_submitted',
      jobTitle: targetJob.title
    };

    // Send notification to employer
    const employerNotif: EmailNotification = {
      id: `notif-${Date.now()}-emp`,
      recipientEmail: 'sarah.jenkins@techflow.com',
      recipientName: targetJob.company,
      subject: `New Application Received: ${newApp.candidateName} for ${targetJob.title}`,
      body: `Hello Team,\n\n${newApp.candidateName} (${newApp.candidateEmail}) has just applied for "${targetJob.title}".\n\nLog into your Employer Dashboard to review candidate details, resume attachment, and update application status.`,
      sentAt: new Date().toISOString(),
      read: false,
      type: 'application_submitted',
      jobTitle: targetJob.title
    };

    notifications.unshift(candidateNotif);
    notifications.unshift(employerNotif);

    res.status(201).json(newApp);
  });

  // 9. PATCH /api/applications/:id/status (Employer updates status & note)
  app.patch('/api/applications/:id/status', (req, res) => {
    const { status, feedbackNotes } = req.body;
    const appIndex = applications.findIndex(a => a.id === req.params.id);

    if (appIndex === -1) {
      return res.status(404).json({ error: 'Application not found' });
    }

    const appObj = applications[appIndex];
    appObj.status = status || appObj.status;
    if (feedbackNotes !== undefined) {
      appObj.feedbackNotes = feedbackNotes;
    }
    appObj.updatedAt = new Date().toISOString();

    // Send status update email notification to candidate
    const statusNotif: EmailNotification = {
      id: `notif-${Date.now()}`,
      recipientEmail: appObj.candidateEmail,
      recipientName: appObj.candidateName,
      subject: `Status Update: Your Application for ${appObj.jobTitle} at ${appObj.company}`,
      body: `Dear ${appObj.candidateName},\n\nYour application status for "${appObj.jobTitle}" at ${appObj.company} has been updated to: **${appObj.status}**.\n\n${feedbackNotes ? `Employer Note:\n"${feedbackNotes}"\n\n` : ''}Check your Candidate Dashboard for details or further instructions.\n\nWarm regards,\n${appObj.company} Talent Acquisition`,
      sentAt: new Date().toISOString(),
      read: false,
      type: 'status_changed',
      jobTitle: appObj.jobTitle
    };

    notifications.unshift(statusNotif);

    res.json(appObj);
  });

  // 10. GET /api/users/me & PUT /api/users/me
  app.get('/api/users/me', (req, res) => {
    const role = (req.query.role as string) || 'candidate';
    const user = users[role] || users['candidate'];
    res.json(user);
  });

  app.put('/api/users/me', (req, res) => {
    const role = (req.body.role as string) || 'candidate';
    if (!users[role]) {
      users[role] = { ...defaultUsers[role], id: `user-${role}-${Date.now()}` };
    }
    users[role] = {
      ...users[role],
      ...req.body,
      updatedAt: new Date().toISOString()
    };
    res.json(users[role]);
  });

  // 11. GET /api/notifications & PATCH /api/notifications/:id/read
  app.get('/api/notifications', (req, res) => {
    const email = req.query.email as string;
    let list = [...notifications];
    if (email) {
      list = list.filter(n => n.recipientEmail.toLowerCase() === email.toLowerCase());
    }
    res.json(list);
  });

  app.patch('/api/notifications/:id/read', (req, res) => {
    const target = notifications.find(n => n.id === req.params.id);
    if (target) {
      target.read = true;
    }
    res.json({ success: true });
  });

  // 12. POST /api/generate-description (Gemini AI assistant for Job Description or Cover Letter)
  app.post('/api/generate-description', async (req, res) => {
    const { promptType, jobTitle, category, company, keyPoints } = req.body;

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        // Fallback generator if API key is not yet set
        const defaultDesc = `We are looking for an exceptional ${jobTitle || 'Professional'} to join our ${category || 'team'} at ${company || 'our company'}. In this role, you will collaborate across functional teams to drive innovation, design robust solutions, and support key projects. Key expectations include strong problem solving skills, clear communication, and a passion for craftsmanship.`;
        return res.json({ result: defaultDesc });
      }

      const ai = new GoogleGenAI({ apiKey });

      let promptText = '';
      if (promptType === 'job_description') {
        promptText = `Write a professional, compelling job description (around 150-200 words) for a position titled "${jobTitle}" in the "${category}" department at company "${company}". Key points / requirements to include: ${keyPoints || 'Modern tech stack, team collaboration, career growth opportunities'}. Keep it clear, encouraging, and structured.`;
      } else if (promptType === 'cover_letter') {
        promptText = `Write a polished, professional 2-paragraph cover letter from a candidate applying for the job titled "${jobTitle}" at company "${company}". Key candidate highlights to include: ${keyPoints || '4+ years relevant experience, strong problem solving, enthusiasm for company growth'}.`;
      } else {
        promptText = `Provide a concise overview for a position titled "${jobTitle}" at "${company}".`;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: promptText,
      });

      const generatedText = response.text || 'Generated description not available.';
      res.json({ result: generatedText.trim() });
    } catch (err: any) {
      console.error('Error in AI generation:', err);
      res.status(500).json({
        error: 'Failed to generate text with AI',
        details: err?.message || 'Unknown error'
      });
    }
  });

  // ==========================================
  // VITE / STATIC SERVING
  // ==========================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Job Board server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
