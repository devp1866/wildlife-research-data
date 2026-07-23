# Wildlife Research — Web Frontend

This is the Next.js frontend application for the Wildlife Research Data Management Platform. It provides the user interface for researchers to manage projects, upload camera trap images, and review AI classification results.

## Tech Stack
- **Framework**: Next.js (App Router)
- **Styling**: Tailwind CSS, ShadCN UI
- **State/Data**: React Query, Zustand (where applicable), React Context
- **Icons**: Lucide React
- **Data Visualization**: Recharts

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure Environment Variables:
   Create a `.env` file in the root of `apps/web`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   NEXT_PUBLIC_API_URL=http://localhost:3001
   ```

3. Run the development server:
   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Features
- **Authentication**: JWT-based authentication via Supabase.
- **Projects Dashboard**: Manage and switch between active research projects.
- **Explorer**: Navigate folder trees, view large image datasets efficiently using `react-virtual` and custom lazy-loading.
- **Analytics**: Visualize species distribution and verification status using Recharts.
- **Review Pipeline**: Human-in-the-loop review interface for AI classifications.

## Architecture Notes
The frontend connects to the `apps/api` Express gateway for all data operations except Authentication, which interfaces directly with Supabase via `@supabase/ssr`.
