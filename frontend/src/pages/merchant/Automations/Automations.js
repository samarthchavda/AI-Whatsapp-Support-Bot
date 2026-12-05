import React from 'react';
import { useParams } from 'react-router-dom';
import AutomationList from './AutomationList';
import AutomationEditor from './AutomationEditor';
import AutomationReport from './AutomationReport';
import './Automations.css';

export default function Automations({ view, admin }) {
  const { id } = useParams();
  return (
    <div className="container merchant-data-page automations-page">
      {view === 'editor' ? <AutomationEditor key={id || 'new'} id={id} admin={admin} />
        : view === 'report' ? <AutomationReport id={id} /> : <AutomationList />}
    </div>
  );
}
