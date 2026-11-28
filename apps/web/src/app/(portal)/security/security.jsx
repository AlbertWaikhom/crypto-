'use client';

import * as React from 'react';
import { Navigate } from 'react-router-dom';

export default function SecurityPage() {
  return <Navigate to="/settings?tab=profile" replace />;
}
