import { useEffect } from 'react';
import { motion, useSpring, useTransform } from 'framer-motion';

export default function AnimatedNumber({ value, prefix = '', suffix = '', maxFractionDigits = 0 }) {
  const spring = useSpring(value, {
    mass: 0.8,
    stiffness: 75,
    damping: 15
  });

  useEffect(() => {
    spring.set(value);
  }, [value, spring]);

  const display = useTransform(spring, (current) => {
    const formatted = current.toLocaleString('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxFractionDigits
    });
    return `${prefix}${formatted}${suffix}`;
  });

  return <motion.span>{display}</motion.span>;
}
