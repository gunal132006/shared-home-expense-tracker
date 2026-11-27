import { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';

const MemberContext = createContext();

const DEFAULT_MEMBERS = ['Gunal', 'Gopi', 'Sathish', 'Sekar', 'Vishnu', 'Kumar', 'Hemu'];

export function MemberProvider({ children }) {
  const { data: activeMembersData = [], refetch: refetchMembers } = useQuery({
    queryKey: ['members', 'active'],
    queryFn: async () => {
      const res = await axios.get('/api/members/active');
      return res.data;
    },
    staleTime: 0,
    refetchOnWindowFocus: true
  });

  // Extract active member names (supporting both string array and object array)
  const activeNames = useMemo(() => (
    activeMembersData.length > 0
      ? activeMembersData.map(m => (typeof m === 'string' ? m : m.name))
      : DEFAULT_MEMBERS
  ), [activeMembersData]);

  const [selectedMember, setSelectedMember] = useState(() => {
    const saved = localStorage.getItem('activeMember');
    return saved || DEFAULT_MEMBERS[0];
  });

  // Derive activeMember so archived members automatically fall back to the first active member without cascading renders
  const activeMember = useMemo(() => {
    if (activeMembersData.length > 0 && !activeNames.includes(selectedMember)) {
      return activeNames[0];
    }
    return selectedMember;
  }, [activeMembersData.length, activeNames, selectedMember]);

  useEffect(() => {
    if (activeMember) {
      localStorage.setItem('activeMember', activeMember);
    }
  }, [activeMember]);

  return (
    <MemberContext.Provider 
      value={{ 
        activeMember, 
        setActiveMember: setSelectedMember, 
        MEMBERS: activeNames, 
        activeMembers: activeMembersData,
        refetchMembers 
      }}
    >
      {children}
    </MemberContext.Provider>
  );
}

export function useMember() {
  return useContext(MemberContext);
}
